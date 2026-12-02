package dev.slxt.agora.twa.update;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import java.io.File;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

import dev.slxt.agora.twa.R;

/**
 * agora: Update-Hinweis vor dem Start der TWA – „Agora X.Y.Z ist da“, „Jetzt aktualisieren“ / „Später“ (24 h), Link
 * zur Release-Seite. Jetzt: laden (Fortschritt) → prüfen → ggf. Erlaubnis „Unbekannte Apps installieren“ → Android
 * installiert (meist mit Rückfrage) und beendet die App dabei. Ist die installierte App mit einem anderen Schlüssel
 * signiert (z. B. Test-Build 1.0.0), erklärt der Bildschirm die einmalige Neuinstallation. Ergebnis an
 * {@link UpdateStart}: egal welches – danach startet die TWA.
 */
public class UpdateActivity extends Activity {
    static final String AKTION_STATUS = "dev.slxt.agora.twa.update.INSTALL_STATUS";
    private static final String ZUSTAND = "zustand";

    private enum Zustand { ANGEBOT, LADEN, ERLAUBNIS, INSTALLIEREN, FEHLER, ANDERER_SCHLUESSEL }

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService arbeit = Executors.newSingleThreadExecutor();
    private final AtomicBoolean abbruch = new AtomicBoolean();

    private UpdateSpeicher speicher;
    private UpdateLogik.Release release;
    private Zustand zustand = Zustand.ANGEBOT;
    private File geladen;
    private boolean beendet;

    private TextView titel;
    private TextView text;
    private TextView status;
    private ProgressBar balken;
    private Button jetzt;
    private Button spaeter;
    private TextView seite;
    private Object zurueck;

    /** Hinweis beim Start zeigen? (Selbst-Update aktiv, Start über das App-Symbol, neuere Version bekannt, nicht verschoben.) */
    static boolean zeigen(Context c, Intent start) {
        if (start == null || !UpdateLogik.hinweisBeiStart(start.getAction(), start.getData() != null)
                || !UpdateHilfe.aktiv(c)) return false;
        UpdateSpeicher s = new UpdateSpeicher(c);
        UpdateLogik.Release r = s.bekannt();
        return r != null && UpdateLogik.hinweisZeigen(System.currentTimeMillis(), UpdateHilfe.installierterCode(c),
                r.versionCode, s.spaeterFuer(), s.spaeterBis());
    }

    @Override
    protected void onCreate(Bundle gespeichert) {
        super.onCreate(gespeichert);
        setContentView(R.layout.activity_update);
        titel = findViewById(R.id.update_titel);
        text = findViewById(R.id.update_text);
        status = findViewById(R.id.update_status);
        balken = findViewById(R.id.update_balken);
        jetzt = findViewById(R.id.update_jetzt);
        spaeter = findViewById(R.id.update_spaeter);
        seite = findViewById(R.id.update_seite);

        speicher = new UpdateSpeicher(this);
        release = speicher.bekannt();
        if (release == null || release.versionCode <= UpdateHilfe.installierterCode(this)) {
            fertig(RESULT_OK);   // inzwischen aktualisiert (oder nichts bekannt)
            return;
        }
        jetzt.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                jetztGedrueckt();
            }
        });
        spaeter.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                spaeter();
            }
        });
        seite.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                oeffnen(release.seite);
            }
        });
        zurueckAbfangen();

        Zustand z = Zustand.ANGEBOT;
        if (speicher.andererSchluessel(release.versionCode)) z = Zustand.ANDERER_SCHLUESSEL;
        else if (gespeichert != null && Zustand.ERLAUBNIS.name().equals(gespeichert.getString(ZUSTAND))) z = Zustand.ERLAUBNIS;
        zeige(z, null);
        if (AKTION_STATUS.equals(getIntent().getAction())) installStatus(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (AKTION_STATUS.equals(intent.getAction())) installStatus(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        // zurück aus den Einstellungen: mit Erlaubnis gleich weiter
        if (zustand == Zustand.ERLAUBNIS && darfInstallieren()) {
            if (geladen != null && geladen.isFile()) installieren();
            else laden();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle aus) {
        super.onSaveInstanceState(aus);
        aus.putString(ZUSTAND, zustand.name());
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (isFinishing()) abbruch.set(true);
        arbeit.shutdown();
        if (Build.VERSION.SDK_INT >= 33 && zurueck != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) zurueck);
        }
    }

    // ---- Knöpfe ----

    private void jetztGedrueckt() {
        switch (zustand) {
            case ANDERER_SCHLUESSEL:
                oeffnen(release.seite);
                break;
            case ERLAUBNIS:
                erlaubnisOeffnen();
                break;
            case ANGEBOT:
            case FEHLER:
                laden();
                break;
            default:
                break;   // läuft schon
        }
    }

    /** „Später“ (auch Zurück): Hinweis für diese Version 24 h ausblenden, App starten. */
    private void spaeter() {
        if (release != null) speicher.spaeter(release.versionCode, System.currentTimeMillis() + UpdateLogik.SPAETER);
        abbruch.set(true);
        fertig(RESULT_CANCELED);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        spaeter();
    }

    /** Ab Android 13 (vorausschauendes Zurück, mit targetSdk 36 Pflicht) kommt Zurück über den Dispatcher. */
    private void zurueckAbfangen() {
        if (Build.VERSION.SDK_INT < 33) return;
        OnBackInvokedCallback cb = new OnBackInvokedCallback() {
            @Override
            public void onBackInvoked() {
                spaeter();
            }
        };
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb);
        zurueck = cb;
    }

    private void fertig(int ergebnis) {
        if (beendet) return;
        beendet = true;
        setResult(ergebnis);
        finish();
    }

    private void oeffnen(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            zeige(zustand, getString(R.string.update_kein_browser));
        }
    }

    // ---- Ablauf ----

    private boolean darfInstallieren() {
        return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
    }

    private void laden() {
        zeige(Zustand.LADEN, getString(R.string.update_laden));
        final Context app = getApplicationContext();
        final UpdateLogik.Release r = release;
        abbruch.set(false);
        arbeit.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    final File f = UpdateLader.laden(app, r, new UpdateLader.Fortschritt() {
                        @Override
                        public void geladen(final long bytes, final long gesamt) {
                            ui.post(new Runnable() {
                                @Override
                                public void run() {
                                    fortschritt(bytes, gesamt);
                                }
                            });
                        }
                    }, abbruch);
                    ui.post(new Runnable() {
                        @Override
                        public void run() {
                            geladen = f;
                            speicher.andererSchluessel(r.versionCode, false);
                            installieren();
                        }
                    });
                } catch (final UpdateLader.Fehler e) {
                    if (e.grund == UpdateLader.Fehler.Grund.ANDERER_SCHLUESSEL) speicher.andererSchluessel(r.versionCode, true);
                    ui.post(new Runnable() {
                        @Override
                        public void run() {
                            ladeFehler(e);
                        }
                    });
                }
            }
        });
    }

    private void fortschritt(long bytes, long gesamt) {
        if (zustand != Zustand.LADEN) return;
        if (gesamt > 0) {
            int prozent = (int) Math.min(100, bytes * 100 / gesamt);
            balken.setIndeterminate(false);
            balken.setProgress(prozent);
            setzeStatus(getString(R.string.update_laden_prozent, prozent));
        }
    }

    private void ladeFehler(UpdateLader.Fehler e) {
        switch (e.grund) {
            case ABGEBROCHEN:
                break;
            case ANDERER_SCHLUESSEL:
                zeige(Zustand.ANDERER_SCHLUESSEL, null);
                break;
            case PRUEFUNG:
                zeige(Zustand.FEHLER, getString(R.string.update_fehler_pruefung));
                break;
            default:
                zeige(Zustand.FEHLER, getString(R.string.update_fehler_netz));
                break;
        }
    }

    private void installieren() {
        if (!darfInstallieren()) {
            zeige(Zustand.ERLAUBNIS, null);
            return;
        }
        zeige(Zustand.INSTALLIEREN, getString(R.string.update_installieren));
        final Context app = getApplicationContext();
        final File f = geladen;
        arbeit.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    UpdateInstallation.starten(app, f);
                } catch (final IOException | RuntimeException e) {
                    ui.post(new Runnable() {
                        @Override
                        public void run() {
                            zeige(Zustand.FEHLER, getString(R.string.update_fehler_installation, String.valueOf(e.getMessage())));
                        }
                    });
                }
            }
        });
    }

    private void erlaubnisOeffnen() {
        try {
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
        } catch (ActivityNotFoundException e) {
            zeige(Zustand.FEHLER, getString(R.string.update_erlaubnis_fehlt));
        }
    }

    /** Antwort des PackageInstallers. */
    @SuppressWarnings("deprecation")
    private void installStatus(Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        switch (st) {
            case PackageInstaller.STATUS_PENDING_USER_ACTION: {
                Intent bestaetigen = Build.VERSION.SDK_INT >= 33
                        ? i.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                        : (Intent) i.getParcelableExtra(Intent.EXTRA_INTENT);
                if (bestaetigen == null) {
                    zeige(Zustand.FEHLER, getString(R.string.update_fehler_installation, "?"));
                    return;
                }
                // Knopf „Erneut versuchen“ bleibt nutzbar, falls das Fenster ohne Antwort verschwindet
                zeige(Zustand.FEHLER, getString(R.string.update_bestaetigen));
                try {
                    startActivity(bestaetigen);
                } catch (ActivityNotFoundException | SecurityException e) {
                    zeige(Zustand.FEHLER, getString(R.string.update_fehler_installation, String.valueOf(e.getMessage())));
                }
                break;
            }
            case PackageInstaller.STATUS_SUCCESS:
                fertig(RESULT_OK);   // meist beendet Android die App schon vorher
                break;
            case PackageInstaller.STATUS_FAILURE_ABORTED:
                zeige(Zustand.FEHLER, getString(R.string.update_abgebrochen));
                break;
            default: {
                String m = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                zeige(Zustand.FEHLER, getString(R.string.update_fehler_installation, m != null ? m : String.valueOf(st)));
                break;
            }
        }
    }

    // ---- Anzeige ----

    private void zeige(Zustand z, String meldung) {
        zustand = z;
        boolean schluessel = z == Zustand.ANDERER_SCHLUESSEL;
        boolean erlaubnis = z == Zustand.ERLAUBNIS;
        boolean beschaeftigt = z == Zustand.LADEN || z == Zustand.INSTALLIEREN;

        titel.setText(schluessel ? getString(R.string.update_schluessel_titel)
                : erlaubnis ? getString(R.string.update_erlaubnis_titel)
                : getString(R.string.update_titel, release.version));
        text.setText(schluessel ? getString(R.string.update_schluessel_text, release.version)
                : erlaubnis ? getString(R.string.update_erlaubnis_text)
                : getString(R.string.update_text));
        jetzt.setText(schluessel ? R.string.update_schluessel_knopf
                : erlaubnis ? R.string.update_erlaubnis_knopf
                : z == Zustand.FEHLER ? R.string.update_erneut
                : R.string.update_jetzt);
        jetzt.setEnabled(!beschaeftigt);
        seite.setVisibility(schluessel ? View.GONE : View.VISIBLE);

        balken.setVisibility(beschaeftigt ? View.VISIBLE : View.GONE);
        if (beschaeftigt) {
            balken.setIndeterminate(true);
            balken.setProgress(0);
        }
        setzeStatus(meldung);
    }

    private void setzeStatus(String meldung) {
        status.setVisibility(meldung == null ? View.GONE : View.VISIBLE);
        status.setText(meldung);
    }
}
