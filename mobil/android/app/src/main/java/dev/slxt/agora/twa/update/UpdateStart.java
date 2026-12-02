package dev.slxt.agora.twa.update;

import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

/**
 * agora: Grundlage von LauncherActivity (die von Bubblewrap erzeugte Klasse erbt von hier, siehe
 * mobil/scripts/twa-erzeugen.js). Prüft beim Start im Hintergrund auf Updates (höchstens alle 12 h) und zeigt – nur beim
 * Start über das App-Symbol, nicht bei Links oder Verknüpfungen – vor der Trusted Web Activity den Update-Hinweis, wenn
 * eine neuere Version bekannt und nicht mit „Später“ verschoben ist. Danach startet die TWA wie immer (androidbrowserhelper:
 * shouldLaunchImmediately() + launchTwa()). Fehler im Update-Teil halten den Start nie auf.
 */
public class UpdateStart extends com.google.androidbrowserhelper.trusted.LauncherActivity {
    private static final String TAG = "AgoraUpdate";
    private static final String WARTET = "dev.slxt.agora.twa.update.WARTET";
    private static final int ANFRAGE = 0x4167;

    /** Der Update-Hinweis liegt obenauf; die TWA startet, wenn er zurückkommt. */
    private boolean wartet;

    @Override
    protected void onCreate(Bundle gespeichert) {
        // vor super.onCreate(): dort fragt LauncherActivity shouldLaunchImmediately() ab
        wartet = gespeichert != null && gespeichert.getBoolean(WARTET);
        super.onCreate(gespeichert);
    }

    @Override
    protected boolean shouldLaunchImmediately() {
        if (wartet) return false;   // Activity neu erzeugt, während der Hinweis offen ist
        try {
            UpdateDienst.planen(this);
            UpdatePruefung.wennFaellig(this);
            if (UpdateActivity.zeigen(this, getIntent())) {
                startActivityForResult(new Intent(this, UpdateActivity.class), ANFRAGE);
                wartet = true;
                return false;
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "Update-Hinweis übersprungen", e);
        }
        return true;
    }

    @Override
    protected void onActivityResult(int anfrage, int ergebnis, Intent daten) {
        super.onActivityResult(anfrage, ergebnis, daten);
        if (anfrage != ANFRAGE || !wartet) return;
        wartet = false;
        launchTwa();
        // Der Startbildschirm wartet auf onEnterAnimationComplete(); das kam schon oder kommt nicht mehr, weil die
        // Activity unter dem Hinweis lag. Doppelt aufgerufen schadet es nicht.
        getWindow().getDecorView().post(new Runnable() {
            @Override
            public void run() {
                onEnterAnimationComplete();
            }
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle aus) {
        super.onSaveInstanceState(aus);
        aus.putBoolean(WARTET, wartet);
    }
}
