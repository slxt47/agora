package dev.slxt.agora.twa.update;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * agora: Installiert die geprüfte APK über eine PackageInstaller-Sitzung. Das Ergebnis (Bestätigung nötig, Erfolg,
 * Fehler) kommt als Intent an {@link UpdateActivity} (onNewIntent, Aktion {@link UpdateActivity#AKTION_STATUS}).
 */
final class UpdateInstallation {
    private UpdateInstallation() {}

    /** Blockiert (Datei kopieren) – nie im UI-Thread. */
    static void starten(Context c, File apk) throws IOException {
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo alt : pi.getMySessions()) {   // liegen gebliebene Sitzungen verwerfen
            try {
                pi.abandonSession(alt.getSessionId());
            } catch (RuntimeException e) {
                // schon weg
            }
        }
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        p.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= 26) p.setInstallReason(PackageManager.INSTALL_REASON_USER);
        // Ab Android 12 ohne Rückfrage, wenn Agora selbst die App zuletzt installiert hat; sonst fragt Android nach
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        PackageInstaller.Session s = pi.openSession(id);
        boolean abgeschickt = false;
        try {
            try (InputStream in = new FileInputStream(apk); OutputStream aus = s.openWrite("agora.apk", 0, apk.length())) {
                byte[] puffer = new byte[64 * 1024];
                int n;
                while ((n = in.read(puffer)) > 0) aus.write(puffer, 0, n);
                s.fsync(aus);
            }
            Intent status = new Intent(c, UpdateActivity.class)
                    .setAction(UpdateActivity.AKTION_STATUS)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            // MUTABLE: Android trägt Status und Bestätigungs-Intent ein (der Intent selbst ist explizit)
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pi2 = PendingIntent.getActivity(c, id, status, flags);
            s.commit(pi2.getIntentSender());
            abgeschickt = true;
        } finally {
            try {
                if (!abgeschickt) s.abandon();
                s.close();
            } catch (RuntimeException e) {
                // Sitzung ist schon zu
            }
        }
    }
}
