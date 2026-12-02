package dev.slxt.agora.twa.update;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.util.Log;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * agora: Hintergrund-Job (JobScheduler) – etwa alle 12 h, nur mit Netz: nach einem neuen Release sehen und es im WLAN
 * (ungemessenes Netz) schon laden und prüfen, damit „Jetzt aktualisieren“ sofort installiert. Geplant bei jedem
 * App-Start; nach einem Neustart des Geräts wieder beim nächsten App-Start (ohne RECEIVE_BOOT_COMPLETED).
 */
public class UpdateDienst extends JobService {
    private static final int JOB_ID = 0x41676f72;   // „Agor“
    private static final String TAG = "AgoraUpdate";

    private final AtomicBoolean abbruch = new AtomicBoolean();

    /** Job einplanen, falls noch nicht geschehen. */
    public static void planen(Context c) {
        try {
            if (!UpdateHilfe.aktiv(c)) return;
            JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null || js.getPendingJob(JOB_ID) != null) return;
            JobInfo.Builder b = new JobInfo.Builder(JOB_ID, new ComponentName(c, UpdateDienst.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(UpdateLogik.PRUEF_ABSTAND, 3 * UpdateLogik.STUNDE);
            if (Build.VERSION.SDK_INT >= 26) b.setRequiresBatteryNotLow(true);
            js.schedule(b.build());
        } catch (RuntimeException e) {
            Log.i(TAG, "Job nicht geplant: " + e);   // dann eben nur die Prüfung beim Start
        }
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        abbruch.set(false);
        final Context app = getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    arbeiten(app);
                } finally {
                    jobFinished(params, false);
                }
            }
        }, "agora-update").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        abbruch.set(true);
        return false;   // periodisch – der nächste Lauf kommt ohnehin
    }

    private void arbeiten(Context app) {
        UpdateSpeicher s = new UpdateSpeicher(app);
        if (UpdateLogik.jobPruefen(System.currentTimeMillis(), s.letzterVersuch())) UpdatePruefung.jetzt(app);
        UpdateLogik.Release r = s.bekannt();
        if (r == null || r.versionCode <= UpdateHilfe.installierterCode(app) || s.andererSchluessel(r.versionCode)) return;
        if (!UpdateHilfe.ungemessen(app) || abbruch.get()) return;
        try {
            UpdateLader.laden(app, r, null, abbruch);
        } catch (UpdateLader.Fehler e) {
            if (e.grund == UpdateLader.Fehler.Grund.ANDERER_SCHLUESSEL) s.andererSchluessel(r.versionCode, true);
            Log.i(TAG, "Vorladen: " + e.getMessage());
        }
    }
}
