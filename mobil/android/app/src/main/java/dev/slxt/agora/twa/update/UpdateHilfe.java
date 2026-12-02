package dev.slxt.agora.twa.update;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.ConnectivityManager;
import android.os.Build;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.Set;

import javax.net.ssl.HttpsURLConnection;

/** agora: Hilfen für das Selbst-Update – Gerät, Paket, Signaturen, HTTPS. */
final class UpdateHilfe {
    private UpdateHilfe() {}

    /** Ohne Geräte- oder Nutzerkennung: GitHub verlangt nur irgendeinen User-Agent. */
    static final String USER_AGENT = "Agora-Android-Update";
    private static final String PLAY_STORE = "com.android.vending";

    /**
     * Selbst-Update nur für die APK von GitHub. Kam die App aus Google Play, aktualisiert Play sie (Play erlaubt kein
     * Selbst-Update) – dann prüft die App gar nicht erst.
     */
    static boolean aktiv(Context c) {
        try {
            return !PLAY_STORE.equals(installierer(c));
        } catch (RuntimeException e) {
            return true;
        }
    }

    @SuppressWarnings("deprecation")
    private static String installierer(Context c) {
        PackageManager pm = c.getPackageManager();
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                return pm.getInstallSourceInfo(c.getPackageName()).getInstallingPackageName();
            } catch (PackageManager.NameNotFoundException e) {
                return null;
            }
        }
        return pm.getInstallerPackageName(c.getPackageName());
    }

    @SuppressWarnings("deprecation")
    static long versionCode(PackageInfo i) {
        return Build.VERSION.SDK_INT >= 28 ? i.getLongVersionCode() : i.versionCode;
    }

    static long installierterCode(Context c) {
        try {
            return versionCode(c.getPackageManager().getPackageInfo(c.getPackageName(), 0));
        } catch (PackageManager.NameNotFoundException e) {
            return Long.MAX_VALUE;   // kann nicht passieren; sicherheitshalber nie ein Update anbieten
        }
    }

    /** Ungemessenes Netz (WLAN): dann lädt der Hintergrund-Job die APK schon vor. */
    static boolean ungemessen(Context c) {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        return cm != null && cm.getActiveNetwork() != null && !cm.isActiveNetworkMetered();
    }

    // ---- Signaturen ----

    /** Zertifikate eines Pakets als SHA-256-Hex: aktuelle Signierer und (APK-Signatur v3) früherer Verlauf. */
    static final class Zertifikate {
        final Set<String> aktuell = new HashSet<>();
        final Set<String> verlauf = new HashSet<>();
    }

    @SuppressWarnings("deprecation")
    private static int signaturFlags() {
        // GET_SIGNATURES zusätzlich: Android 9 liest bei Archiven die Zertifikate sonst nicht
        int f = PackageManager.GET_SIGNATURES;
        if (Build.VERSION.SDK_INT >= 28) f |= PackageManager.GET_SIGNING_CERTIFICATES;
        return f;
    }

    static Zertifikate installiert(Context c) throws PackageManager.NameNotFoundException {
        PackageManager pm = c.getPackageManager();
        PackageInfo i = Build.VERSION.SDK_INT >= 33
                ? pm.getPackageInfo(c.getPackageName(), PackageManager.PackageInfoFlags.of(signaturFlags()))
                : pm.getPackageInfo(c.getPackageName(), signaturFlags());
        return zertifikate(i);
    }

    /** Paketinfo einer APK-Datei mit Signaturen, null wenn Android sie nicht lesen kann. */
    static PackageInfo archiv(Context c, File apk) {
        PackageManager pm = c.getPackageManager();
        return Build.VERSION.SDK_INT >= 33
                ? pm.getPackageArchiveInfo(apk.getPath(), PackageManager.PackageInfoFlags.of(signaturFlags()))
                : pm.getPackageArchiveInfo(apk.getPath(), signaturFlags());
    }

    @SuppressWarnings("deprecation")
    static Zertifikate zertifikate(PackageInfo i) {
        Zertifikate z = new Zertifikate();
        if (Build.VERSION.SDK_INT >= 28 && i.signingInfo != null) {
            SigningInfo s = i.signingInfo;
            hinzu(z.aktuell, s.getApkContentsSigners());
            if (!s.hasMultipleSigners()) hinzu(z.verlauf, s.getSigningCertificateHistory());
        }
        if (z.aktuell.isEmpty()) hinzu(z.aktuell, i.signatures);
        z.verlauf.addAll(z.aktuell);
        return z;
    }

    private static void hinzu(Set<String> ziel, Signature[] signaturen) {
        if (signaturen == null) return;
        for (Signature s : signaturen) {
            if (s != null) ziel.add(UpdateLogik.hex(sha256().digest(s.toByteArray())));
        }
    }

    static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static String sha256(File f) throws IOException {
        MessageDigest md = sha256();
        try (InputStream in = new FileInputStream(f)) {
            byte[] puffer = new byte[64 * 1024];
            int n;
            while ((n = in.read(puffer)) > 0) md.update(puffer, 0, n);
        }
        return UpdateLogik.hex(md.digest());
    }

    // ---- HTTPS ----

    /** Verbindung nur per HTTPS, ohne Cache und Cookies; Weiterleitungen (github.com → Download-Server) erlaubt. */
    static HttpsURLConnection oeffnen(String url) throws IOException {
        if (!url.startsWith("https://")) throw new IOException("nur https");
        HttpsURLConnection v = (HttpsURLConnection) new URL(url).openConnection();
        v.setConnectTimeout(15_000);
        v.setReadTimeout(30_000);
        v.setUseCaches(false);
        v.setInstanceFollowRedirects(true);
        v.setRequestProperty("User-Agent", USER_AGENT);
        return v;
    }

    /** Antwort als Text (UTF-8), höchstens grenze Bytes. */
    static String text(InputStream in, int grenze) throws IOException {
        ByteArrayOutputStream aus = new ByteArrayOutputStream();
        byte[] puffer = new byte[16 * 1024];
        int n;
        try {
            while ((n = in.read(puffer)) > 0) {
                if (aus.size() + n > grenze) throw new IOException("Antwort zu groß");
                aus.write(puffer, 0, n);
            }
        } finally {
            in.close();
        }
        return aus.toString("UTF-8");
    }

    static String laden(String url, int grenze) throws IOException {
        HttpsURLConnection v = oeffnen(url);
        try {
            int code = v.getResponseCode();
            if (code != 200) throw new IOException("HTTP " + code);
            return text(v.getInputStream(), grenze);
        } finally {
            v.disconnect();
        }
    }
}
