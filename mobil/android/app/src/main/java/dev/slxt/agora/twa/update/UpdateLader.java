package dev.slxt.agora.twa.update;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.HttpsURLConnection;

/**
 * agora: Lädt die APK eines Releases in den App-Cache (cache/update/agora-X.Y.Z.apk) und prüft sie, bevor sie
 * installiert wird: SHA-256 laut SHA256SUMS desselben Releases, Paketname, versionCode (= Release, größer als
 * installiert) und Signaturzertifikat (= das der installierten App).
 */
final class UpdateLader {
    private UpdateLader() {}

    static final Object SPERRE = new Object();
    private static final long HOECHSTENS = 100L * 1024 * 1024;

    interface Fortschritt {
        /** gesamt: -1, wenn unbekannt. */
        void geladen(long bytes, long gesamt);
    }

    /** Fehler beim Laden/Prüfen, mit Grund für die Anzeige. */
    static final class Fehler extends Exception {
        enum Grund { NETZ, PRUEFUNG, ANDERER_SCHLUESSEL, ABGEBROCHEN }

        final Grund grund;

        Fehler(Grund grund, String meldung) {
            super(meldung);
            this.grund = grund;
        }
    }

    static File ordner(Context c) {
        return new File(c.getCacheDir(), "update");
    }

    /**
     * Lädt (oder nimmt die schon vorgeladene Datei) und prüft. Blockiert – nie im UI-Thread. Nur ein Download zur selben
     * Zeit (Hintergrund-Job und Update-Bildschirm teilen sich die Datei).
     */
    static File laden(Context c, UpdateLogik.Release r, Fortschritt f, AtomicBoolean abbruch) throws Fehler {
        synchronized (SPERRE) {
            File ordner = ordner(c);
            if (!ordner.isDirectory() && !ordner.mkdirs()) throw new Fehler(Fehler.Grund.NETZ, "Cache nicht beschreibbar");
            File ziel = new File(ordner, r.apkName());
            String soll;
            try {
                soll = UpdateLogik.summeFuer(UpdateHilfe.laden(r.summenUrl, 64 * 1024), r.apkName());
            } catch (IOException e) {
                throw new Fehler(Fehler.Grund.NETZ, "SHA256SUMS: " + e.getMessage());
            }
            if (soll == null) throw new Fehler(Fehler.Grund.PRUEFUNG, "SHA256SUMS ohne " + r.apkName());
            try {
                if (ziel.isFile() && soll.equals(UpdateHilfe.sha256(ziel))) {   // schon vorgeladen
                    pruefen(c, ziel, r);
                    return ziel;
                }
            } catch (IOException e) {
                // neu laden
            }
            //noinspection ResultOfMethodCallIgnored
            ziel.delete();
            File teil = new File(ordner, r.apkName() + ".teil");
            try {
                String ist = herunterladen(r, teil, f, abbruch);
                if (!soll.equals(ist)) throw new Fehler(Fehler.Grund.PRUEFUNG, "SHA-256 passt nicht zu SHA256SUMS");
                if (!teil.renameTo(ziel)) throw new Fehler(Fehler.Grund.NETZ, "Umbenennen fehlgeschlagen");
            } finally {
                //noinspection ResultOfMethodCallIgnored
                teil.delete();
            }
            try {
                pruefen(c, ziel, r);
            } catch (Fehler e) {
                if (e.grund != Fehler.Grund.ANDERER_SCHLUESSEL) {
                    //noinspection ResultOfMethodCallIgnored
                    ziel.delete();
                }
                throw e;
            }
            return ziel;
        }
    }

    /** Lädt nach teil und gibt den SHA-256 zurück. */
    private static String herunterladen(UpdateLogik.Release r, File teil, Fortschritt f, AtomicBoolean abbruch)
            throws Fehler {
        HttpsURLConnection v = null;
        try {
            v = UpdateHilfe.oeffnen(r.apkUrl);
            int code = v.getResponseCode();
            if (code != 200) throw new Fehler(Fehler.Grund.NETZ, "HTTP " + code);
            long gesamt = v.getContentLength() > 0 ? v.getContentLength() : r.apkGroesse;
            if (gesamt > HOECHSTENS || (r.apkGroesse > 0 && gesamt > 0 && gesamt != r.apkGroesse)) {
                throw new Fehler(Fehler.Grund.PRUEFUNG, "unerwartete Größe " + gesamt);
            }
            MessageDigest md = UpdateHilfe.sha256();
            long n = 0;
            long gemeldet = -1;
            try (InputStream in = v.getInputStream(); OutputStream aus = new FileOutputStream(teil)) {
                byte[] puffer = new byte[64 * 1024];
                int k;
                while ((k = in.read(puffer)) > 0) {
                    if (abbruch != null && abbruch.get()) throw new Fehler(Fehler.Grund.ABGEBROCHEN, "abgebrochen");
                    n += k;
                    if (n > HOECHSTENS) throw new Fehler(Fehler.Grund.PRUEFUNG, "Datei zu groß");
                    md.update(puffer, 0, k);
                    aus.write(puffer, 0, k);
                    if (f != null && (n - gemeldet >= 64 * 1024 || n == gesamt)) {
                        f.geladen(n, gesamt);
                        gemeldet = n;
                    }
                }
            }
            if (r.apkGroesse > 0 && n != r.apkGroesse) throw new Fehler(Fehler.Grund.NETZ, "unvollständig");
            return UpdateLogik.hex(md.digest());
        } catch (IOException e) {
            throw new Fehler(Fehler.Grund.NETZ, e.toString());
        } finally {
            if (v != null) v.disconnect();
        }
    }

    /** Paket, Version und Signatur der geladenen APK prüfen. */
    static void pruefen(Context c, File apk, UpdateLogik.Release r) throws Fehler {
        PackageInfo neu = UpdateHilfe.archiv(c, apk);
        if (neu == null) throw new Fehler(Fehler.Grund.PRUEFUNG, "APK nicht lesbar");
        if (!c.getPackageName().equals(neu.packageName)) throw new Fehler(Fehler.Grund.PRUEFUNG, "anderes Paket");
        long code = UpdateHilfe.versionCode(neu);
        if (code != r.versionCode) throw new Fehler(Fehler.Grund.PRUEFUNG, "versionCode " + code + " statt " + r.versionCode);
        if (code <= UpdateHilfe.installierterCode(c)) throw new Fehler(Fehler.Grund.PRUEFUNG, "nicht neuer als installiert");
        UpdateHilfe.Zertifikate installiert;
        try {
            installiert = UpdateHilfe.installiert(c);
        } catch (PackageManager.NameNotFoundException e) {
            throw new Fehler(Fehler.Grund.PRUEFUNG, "installierte App nicht gefunden");
        }
        UpdateHilfe.Zertifikate z = UpdateHilfe.zertifikate(neu);
        if (!UpdateLogik.zertifikatPasst(installiert.aktuell, z.aktuell, z.verlauf)) {
            throw new Fehler(Fehler.Grund.ANDERER_SCHLUESSEL, "anderes Signaturzertifikat");
        }
    }
}
