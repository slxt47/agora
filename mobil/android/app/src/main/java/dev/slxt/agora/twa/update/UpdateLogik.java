package dev.slxt.agora.twa.update;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * agora: Reine Logik des Selbst-Updates, ohne Android-Klassen (Unit-Tests in app/src/test/…/UpdateLogikTest.java):
 * Versionen und versionCode, Auswahl des Releases aus der GitHub-API, SHA256SUMS, wann geprüft und wann der Hinweis
 * gezeigt wird, Vergleich der Signaturzertifikate. Ablauf und Datenschutz: docs/MOBIL.md, „Auto-Update“.
 */
public final class UpdateLogik {
    private UpdateLogik() {}

    /** Öffentliches Repo mit den Releases. Tags der App: android-vX.Y.Z (desktop-v* gehört der Desktop-App). */
    public static final String REPO = "slxt47/agora";
    public static final String API_URL = "https://api.github.com/repos/" + REPO + "/releases?per_page=30";
    /** Nur Dateien aus Releases dieses Repos (GitHub leitet von dort auf seine Download-Server weiter). */
    public static final String DOWNLOAD_PREFIX = "https://github.com/" + REPO + "/releases/download/";
    public static final String SEITE_PREFIX = "https://github.com/" + REPO + "/releases/";
    public static final String SUMMEN = "SHA256SUMS";

    public static final long STUNDE = 60L * 60 * 1000;
    /** So oft wird nachgesehen (Hintergrund-Job und beim Start). */
    public static final long PRUEF_ABSTAND = 12 * STUNDE;
    /** Nach einem Versuch (auch Fehler oder Rate-Limit) frühestens wieder. */
    public static final long VERSUCH_ABSTAND = STUNDE;
    /** „Später“ blendet den Hinweis für diese Version so lange aus. */
    public static final long SPAETER = 24 * STUNDE;

    private static final Pattern VERSION = Pattern.compile("^(\\d{1,4})\\.(\\d{1,2})\\.(\\d{1,2})$");
    private static final String TAG_PREFIX = "android-v";
    private static final Pattern SUMME = Pattern.compile("^([0-9a-fA-F]{64}) [ *](?:\\./)?(\\S.*)$");

    /** versionCode aus „X.Y.Z“ = X·10000 + Y·100 + Z (wie build.gradle und Workflow), -1 bei ungültiger Version. */
    public static int versionCode(String version) {
        if (version == null) return -1;
        Matcher m = VERSION.matcher(version);
        if (!m.matches()) return -1;
        return Integer.parseInt(m.group(1)) * 10000 + Integer.parseInt(m.group(2)) * 100 + Integer.parseInt(m.group(3));
    }

    /** Ein veröffentlichtes Android-Release mit APK und Prüfsummen. */
    public static final class Release {
        public final String version;
        public final int versionCode;
        public final String apkUrl;
        /** Größe laut API in Bytes, -1 wenn unbekannt. */
        public final long apkGroesse;
        public final String summenUrl;
        /** Release-Seite (Notizen) zum Öffnen im Browser. */
        public final String seite;

        public Release(String version, int versionCode, String apkUrl, long apkGroesse, String summenUrl, String seite) {
            this.version = version;
            this.versionCode = versionCode;
            this.apkUrl = apkUrl;
            this.apkGroesse = apkGroesse;
            this.summenUrl = summenUrl;
            this.seite = seite;
        }

        public String apkName() {
            return UpdateLogik.apkName(version);
        }
    }

    public static String apkName(String version) {
        return "agora-" + version + ".apk";
    }

    /**
     * Wählt aus der Antwort von GET /repos/…/releases das höchste veröffentlichte Android-Release: kein Entwurf, keine
     * Vorabversion, Tag genau android-vX.Y.Z, mit den Dateien agora-X.Y.Z.apk und SHA256SUMS aus genau diesem Release.
     * null, wenn es keins gibt.
     */
    public static Release waehle(String json) throws JSONException {
        JSONArray liste = new JSONArray(json);
        Release beste = null;
        for (int i = 0; i < liste.length(); i++) {
            JSONObject r = liste.optJSONObject(i);
            if (r == null || r.optBoolean("draft", true) || r.optBoolean("prerelease", true)) continue;
            String tag = r.optString("tag_name", "");
            if (!tag.startsWith(TAG_PREFIX)) continue;
            String version = tag.substring(TAG_PREFIX.length());
            int code = versionCode(version);
            if (code <= 0 || (beste != null && code <= beste.versionCode)) continue;
            String basis = DOWNLOAD_PREFIX + tag + "/";
            JSONObject apk = datei(r.optJSONArray("assets"), apkName(version), basis);
            JSONObject summen = datei(r.optJSONArray("assets"), SUMMEN, basis);
            if (apk == null || summen == null) continue;
            String seite = r.optString("html_url", "");
            if (!seite.startsWith(SEITE_PREFIX)) seite = SEITE_PREFIX + "tag/" + tag;
            beste = new Release(version, code, apk.optString("browser_download_url"), apk.optLong("size", -1),
                    summen.optString("browser_download_url"), seite);
        }
        return beste;
    }

    private static JSONObject datei(JSONArray dateien, String name, String basis) {
        if (dateien == null) return null;
        for (int i = 0; i < dateien.length(); i++) {
            JSONObject d = dateien.optJSONObject(i);
            if (d == null || !name.equals(d.optString("name"))) continue;
            if (!"uploaded".equals(d.optString("state", "uploaded"))) continue;   // Upload noch nicht fertig
            if (!(basis + name).equals(d.optString("browser_download_url"))) continue;
            return d;
        }
        return null;
    }

    /** SHA-256 (klein geschrieben) für eine Datei aus SHA256SUMS (Format von sha256sum), null wenn nicht enthalten. */
    public static String summeFuer(String text, String datei) {
        if (text == null || datei == null) return null;
        for (String zeile : text.split("\r?\n")) {
            Matcher m = SUMME.matcher(zeile.trim());
            if (m.matches() && m.group(2).equals(datei)) return m.group(1).toLowerCase(Locale.ROOT);
        }
        return null;
    }

    /** Beim App-Start prüfen? Ja, wenn die letzte erfolgreiche Prüfung ≥ 12 h her ist und der letzte Versuch ≥ 1 h. */
    public static boolean pruefungFaellig(long jetzt, long letzterErfolg, long letzterVersuch) {
        if (letzterVersuch > jetzt) letzterVersuch = 0;   // Uhr zurückgestellt: Zeitstempel aus der Zukunft gelten nicht
        if (letzterErfolg > jetzt) letzterErfolg = 0;
        return jetzt - letzterVersuch >= VERSUCH_ABSTAND && jetzt - letzterErfolg >= PRUEF_ABSTAND;
    }

    /** Im Hintergrund-Job prüfen? Der Job läuft ohnehin nur etwa alle 12 h – nur nicht direkt nach einem Versuch. */
    public static boolean jobPruefen(long jetzt, long letzterVersuch) {
        return letzterVersuch > jetzt || jetzt - letzterVersuch >= VERSUCH_ABSTAND;
    }

    /** Wartet bekannt (versionCode) auf Installation, und hat die Person sie nicht gerade mit „Später“ verschoben? */
    public static boolean hinweisZeigen(long jetzt, long installiert, int bekannt, int spaeterFuer, long spaeterBis) {
        if (bekannt <= installiert) return false;
        boolean verschoben = spaeterFuer >= bekannt && jetzt < spaeterBis && spaeterBis - jetzt <= SPAETER;
        return !verschoben;
    }

    /**
     * Hinweis nur bei einem normalen Start über das App-Symbol (ACTION_MAIN ohne Adresse). Links (ACTION_VIEW, z. B.
     * Einladungen) und die Verknüpfungen „Neues Meeting“/„Beitreten“ (MAIN mit Adresse) nie aufhalten – wer gerade in
     * ein Meeting will, kommt sofort hinein; das Update startet die App neu und die Adresse wäre weg.
     */
    public static boolean hinweisBeiStart(String aktion, boolean mitAdresse) {
        return !mitAdresse && (aktion == null || "android.intent.action.MAIN".equals(aktion));
    }

    /**
     * Passt die neue APK zum installierten Schlüssel? Gleiche Signierer – oder (Schlüsselwechsel per APK-Signatur v3)
     * der bisherige Schlüssel steht im Verlauf der neuen APK. Werte: SHA-256 der Zertifikate als Hex.
     */
    public static boolean zertifikatPasst(Set<String> installiert, Set<String> neuAktuell, Set<String> neuVerlauf) {
        if (installiert == null || installiert.isEmpty() || neuAktuell == null || neuAktuell.isEmpty()) return false;
        if (installiert.equals(neuAktuell)) return true;
        return installiert.size() == 1 && neuAktuell.size() == 1 && neuVerlauf != null && neuVerlauf.containsAll(installiert);
    }

    /** Bytes als Hex (klein). */
    public static String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) s.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        return s.toString();
    }
}
