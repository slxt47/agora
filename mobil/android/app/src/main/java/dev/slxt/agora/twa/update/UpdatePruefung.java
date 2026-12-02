package dev.slxt.agora.twa.update;

import android.content.Context;
import android.util.Log;

import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;

/**
 * agora: Fragt die GitHub-API nach dem neuesten Android-Release (ohne Anmeldung, ohne Kennungen) und merkt sich das
 * Ergebnis in {@link UpdateSpeicher}. Fehler, Rate-Limit (60 Anfragen/h je IP) und Funklöcher bleiben still – dann wird
 * frühestens nach einer Stunde wieder gefragt. Mit ETag: ist nichts neu, kommt nur „304“ ohne die ~40 KB Liste (zählt
 * ohne Anmeldung trotzdem zum Limit – bei ~2 Abfragen am Tag je Gerät kein Problem).
 */
public final class UpdatePruefung {
    private UpdatePruefung() {}

    private static final String TAG = "AgoraUpdate";
    private static final ExecutorService HINTERGRUND = Executors.newSingleThreadExecutor();
    private static final Object SPERRE = new Object();

    /** Beim App-Start: im Hintergrund prüfen, wenn die letzte Prüfung älter als 12 h ist. Hält den Start nie auf. */
    public static void wennFaellig(Context c) {
        final Context app = c.getApplicationContext();
        UpdateSpeicher s = new UpdateSpeicher(app);
        if (!UpdateHilfe.aktiv(app)
                || !UpdateLogik.pruefungFaellig(System.currentTimeMillis(), s.letzterErfolg(), s.letzterVersuch())) {
            return;
        }
        HINTERGRUND.execute(new Runnable() {
            @Override
            public void run() {
                jetzt(app);
            }
        });
    }

    /** Prüft sofort (blockiert – nie im UI-Thread aufrufen). true, wenn die API geantwortet hat. */
    static boolean jetzt(Context app) {
        synchronized (SPERRE) {
            UpdateSpeicher s = new UpdateSpeicher(app);
            long t = System.currentTimeMillis();
            s.versuch(t);
            HttpsURLConnection v = null;
            try {
                v = UpdateHilfe.oeffnen(UpdateLogik.API_URL);
                v.setRequestProperty("Accept", "application/vnd.github+json");
                v.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                String etag = s.etag();
                if (etag != null) v.setRequestProperty("If-None-Match", etag);
                int code = v.getResponseCode();
                if (code == 304) {
                    s.erfolg(t, etag, s.bekannt());
                } else if (code == 200) {
                    String json = UpdateHilfe.text(v.getInputStream(), 4 * 1024 * 1024);
                    s.erfolg(t, v.getHeaderField("ETag"), UpdateLogik.waehle(json));
                } else {
                    Log.i(TAG, "GitHub-API: HTTP " + code);   // 403/429 = Rate-Limit, 5xx: später wieder
                    return false;
                }
                aufraeumen(app, s.bekannt());
                return true;
            } catch (Exception e) {
                Log.i(TAG, "Update-Prüfung fehlgeschlagen: " + e);
                return false;
            } finally {
                if (v != null) v.disconnect();
            }
        }
    }

    /** Alte APKs im Cache löschen (installiert oder überholt) – nicht während eines Downloads. */
    static void aufraeumen(Context app, UpdateLogik.Release bekannt) {
        synchronized (UpdateLader.SPERRE) {
            File[] dateien = UpdateLader.ordner(app).listFiles();
            if (dateien == null) return;
            boolean neuer = bekannt != null && bekannt.versionCode > UpdateHilfe.installierterCode(app);
            for (File f : dateien) {
                if (!neuer || !f.getName().equals(bekannt.apkName())) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        }
    }
}
