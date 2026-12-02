package dev.slxt.agora.twa.update;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONException;
import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** agora: reine Logik des Selbst-Updates (./gradlew testDebugUnitTest). */
public class UpdateLogikTest {
    private static final long H = UpdateLogik.STUNDE;
    private static final long JETZT = 1_796_000_000_000L;   // Dezember 2026

    private static String datei(String name) throws IOException {
        InputStream in = UpdateLogikTest.class.getResourceAsStream("/update/" + name);
        assertNotNull(name, in);
        ByteArrayOutputStream aus = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while ((n = in.read(b)) > 0) aus.write(b, 0, n);
        in.close();
        return aus.toString("UTF-8");
    }

    private static Set<String> menge(String... s) {
        return new HashSet<>(Arrays.asList(s));
    }

    // ---- Versionen ----

    @Test
    public void versionCodeWieBuildGradleUndWorkflow() {
        assertEquals(10000, UpdateLogik.versionCode("1.0.0"));
        assertEquals(10100, UpdateLogik.versionCode("1.1.0"));
        assertEquals(10203, UpdateLogik.versionCode("1.2.3"));
        assertEquals(11000, UpdateLogik.versionCode("1.10.0"));
        assertEquals(109999, UpdateLogik.versionCode("10.99.99"));
        assertEquals(1, UpdateLogik.versionCode("0.0.1"));
    }

    @Test
    public void ungueltigeVersionen() {
        for (String v : new String[] {null, "", "1.0", "1.0.0.0", "v1.0.0", "1.0.0-rc1", "1.100.0", "1.0.100", "a.b.c",
                " 1.0.0", "1.0.0 ", "12345.0.0", "-1.0.0"}) {
            assertEquals(String.valueOf(v), -1, UpdateLogik.versionCode(v));
        }
    }

    @Test
    public void hoehereVersionHatHoeherenCode() {
        String[] reihe = {"0.9.9", "1.0.0", "1.0.1", "1.0.99", "1.1.0", "1.9.0", "1.10.0", "1.99.99", "2.0.0"};
        for (int i = 1; i < reihe.length; i++) {
            assertTrue(reihe[i], UpdateLogik.versionCode(reihe[i]) > UpdateLogik.versionCode(reihe[i - 1]));
        }
    }

    // ---- Release-Auswahl ----

    @Test
    public void waehltHoechstesGueltigesRelease() throws Exception {
        UpdateLogik.Release r = UpdateLogik.waehle(datei("releases-faelle.json"));
        assertNotNull(r);
        // 2.0.0 Entwurf, 1.9.0 Vorabversion, 1.8.0 ohne SHA256SUMS, 1.7.0 nur unsigniert, 1.6.0-rc1 ungültig, 1.5.0 Upload
        // unfertig, 1.4.0 fremdes Repo, 1.3.0 Datei aus anderem Release, 1.100.0 ungültig, desktop-v*/v3.0.0 andere Tags
        assertEquals("1.10.0", r.version);
        assertEquals(11000, r.versionCode);
        assertEquals("https://github.com/slxt47/agora/releases/download/android-v1.10.0/agora-1.10.0.apk", r.apkUrl);
        assertEquals("https://github.com/slxt47/agora/releases/download/android-v1.10.0/SHA256SUMS", r.summenUrl);
        assertEquals(5455194L, r.apkGroesse);
        assertEquals("agora-1.10.0.apk", r.apkName());
        // ohne html_url: Seite aus dem Tag
        assertEquals("https://github.com/slxt47/agora/releases/tag/android-v1.10.0", r.seite);
    }

    @Test
    public void liveAntwortDerGithubApi() throws Exception {
        // gespeicherte echte Antwort von GET /repos/slxt47/agora/releases?per_page=30 (2.12.2026): desktop-v1.0.0 und
        // android-v1.0.0 (Debug-Test-Build)
        UpdateLogik.Release r = UpdateLogik.waehle(datei("releases-live-2026-12-02.json"));
        assertNotNull(r);
        assertEquals("1.0.0", r.version);
        assertEquals(10000, r.versionCode);
        assertEquals("https://github.com/slxt47/agora/releases/download/android-v1.0.0/agora-1.0.0.apk", r.apkUrl);
        assertEquals("https://github.com/slxt47/agora/releases/download/android-v1.0.0/SHA256SUMS", r.summenUrl);
        assertEquals("https://github.com/slxt47/agora/releases/tag/android-v1.0.0", r.seite);
        assertEquals(5455194L, r.apkGroesse);
        // installierte 1.1.0 → kein Hinweis
        assertFalse(UpdateLogik.hinweisZeigen(JETZT, 10100, r.versionCode, -1, 0));
    }

    @Test
    public void keinPassendesRelease() throws Exception {
        assertNull(UpdateLogik.waehle("[]"));
        assertNull(UpdateLogik.waehle("[{\"tag_name\":\"desktop-v1.0.0\",\"draft\":false,\"prerelease\":false}]"));
        // ohne draft/prerelease-Felder: vorsichtshalber wie ein Entwurf behandeln
        assertNull(UpdateLogik.waehle("[{\"tag_name\":\"android-v1.0.0\",\"assets\":["
                + "{\"name\":\"agora-1.0.0.apk\",\"browser_download_url\":\"https://github.com/slxt47/agora/releases/download/android-v1.0.0/agora-1.0.0.apk\"},"
                + "{\"name\":\"SHA256SUMS\",\"browser_download_url\":\"https://github.com/slxt47/agora/releases/download/android-v1.0.0/SHA256SUMS\"}]}]"));
    }

    @Test(expected = JSONException.class)
    public void kaputteAntwort() throws Exception {
        UpdateLogik.waehle("{\"message\":\"API rate limit exceeded\"}");
    }

    // ---- SHA256SUMS ----

    @Test
    public void summenLesen() {
        String a = "9b2bc95dd8765f756a8884897b51097d46b04a9856741c83a373ac9cd70c20ea";
        String b = "A08F47105187F76FED0C3E9BEDD8D446B7147B607F2522500EE924BE1FE5220A";
        String text = b + "  agora-1.0.0-unsigned.apk\r\n" + a + "  agora-1.0.0.apk\n";
        assertEquals(a, UpdateLogik.summeFuer(text, "agora-1.0.0.apk"));
        assertEquals(b.toLowerCase(), UpdateLogik.summeFuer(text, "agora-1.0.0-unsigned.apk"));
        assertEquals(a, UpdateLogik.summeFuer(a + " *agora-1.0.0.apk", "agora-1.0.0.apk"));   // Binärmodus
        assertEquals(a, UpdateLogik.summeFuer(a + "  ./agora-1.0.0.apk\n", "agora-1.0.0.apk"));
        assertNull(UpdateLogik.summeFuer(text, "agora-1.1.0.apk"));
        assertNull(UpdateLogik.summeFuer(a.substring(1) + "  agora-1.0.0.apk", "agora-1.0.0.apk"));   // 63 Zeichen
        assertNull(UpdateLogik.summeFuer(a + " agora-1.0.0.apk", "agora-1.0.0.apk"));    // nur ein Leerzeichen
        assertNull(UpdateLogik.summeFuer(a + "  agora-1.0.0.apk.alt", "agora-1.0.0.apk"));
        assertNull(UpdateLogik.summeFuer("", "agora-1.0.0.apk"));
        assertNull(UpdateLogik.summeFuer(null, "agora-1.0.0.apk"));
    }

    // ---- Zeitpunkte ----

    @Test
    public void pruefungBeimStart() {
        assertTrue("nie geprüft", UpdateLogik.pruefungFaellig(JETZT, 0, 0));
        assertFalse("vor 1 h erfolgreich", UpdateLogik.pruefungFaellig(JETZT, JETZT - H, JETZT - H));
        assertFalse("vor 11 h erfolgreich", UpdateLogik.pruefungFaellig(JETZT, JETZT - 11 * H, JETZT - 11 * H));
        assertTrue("vor 12 h erfolgreich", UpdateLogik.pruefungFaellig(JETZT, JETZT - 12 * H, JETZT - 12 * H));
        assertFalse("Fehlversuch vor 30 min", UpdateLogik.pruefungFaellig(JETZT, JETZT - 20 * H, JETZT - H / 2));
        assertTrue("Fehlversuch vor 2 h", UpdateLogik.pruefungFaellig(JETZT, JETZT - 20 * H, JETZT - 2 * H));
        assertTrue("Uhr zurückgestellt", UpdateLogik.pruefungFaellig(JETZT, JETZT + 5 * H, JETZT + 5 * H));
    }

    @Test
    public void pruefungImJob() {
        assertTrue(UpdateLogik.jobPruefen(JETZT, 0));
        assertFalse(UpdateLogik.jobPruefen(JETZT, JETZT - H / 2));
        assertTrue(UpdateLogik.jobPruefen(JETZT, JETZT - H));
        assertTrue(UpdateLogik.jobPruefen(JETZT, JETZT + H));
    }

    @Test
    public void hinweisUndSpaeter() {
        assertFalse("gleiche Version", UpdateLogik.hinweisZeigen(JETZT, 10100, 10100, -1, 0));
        assertFalse("ältere Version", UpdateLogik.hinweisZeigen(JETZT, 10100, 10000, -1, 0));
        assertTrue("neuere Version", UpdateLogik.hinweisZeigen(JETZT, 10100, 10200, -1, 0));
        long bis = JETZT + UpdateLogik.SPAETER;
        assertFalse("gerade „Später“", UpdateLogik.hinweisZeigen(JETZT, 10100, 10200, 10200, bis));
        assertFalse("23 h später", UpdateLogik.hinweisZeigen(JETZT + 23 * H, 10100, 10200, 10200, bis));
        assertTrue("24 h später", UpdateLogik.hinweisZeigen(JETZT + 24 * H, 10100, 10200, 10200, bis));
        assertTrue("„Später“ galt einer älteren Version", UpdateLogik.hinweisZeigen(JETZT, 10100, 10300, 10200, bis));
        assertTrue("Uhr verstellt (Später > 24 h)", UpdateLogik.hinweisZeigen(JETZT, 10100, 10200, 10200, JETZT + 30 * H));
    }

    @Test
    public void hinweisNurBeimNormalenStart() {
        assertTrue(UpdateLogik.hinweisBeiStart("android.intent.action.MAIN", false));
        assertTrue(UpdateLogik.hinweisBeiStart(null, false));
        assertFalse("Einladungslink", UpdateLogik.hinweisBeiStart("android.intent.action.VIEW", true));
        assertFalse("Verknüpfung Neues Meeting", UpdateLogik.hinweisBeiStart("android.intent.action.MAIN", true));
        assertFalse(UpdateLogik.hinweisBeiStart("android.intent.action.SEND", false));
    }

    // ---- Zertifikate ----

    @Test
    public void zertifikate() {
        Set<String> a = menge("aa"), b = menge("bb");
        assertTrue(UpdateLogik.zertifikatPasst(a, menge("aa"), menge("aa")));
        assertFalse("anderer Schlüssel (z. B. Debug-Build)", UpdateLogik.zertifikatPasst(a, b, b));
        assertTrue("Schlüsselwechsel mit Verlauf (v3)", UpdateLogik.zertifikatPasst(a, b, menge("aa", "bb")));
        assertFalse("mehrere Signierer müssen gleich sein", UpdateLogik.zertifikatPasst(menge("aa", "bb"), menge("aa"), menge("aa")));
        assertTrue(UpdateLogik.zertifikatPasst(menge("aa", "bb"), menge("bb", "aa"), menge("aa", "bb")));
        assertFalse("nichts installiert", UpdateLogik.zertifikatPasst(Collections.<String>emptySet(), a, a));
        assertFalse("Archiv ohne Signatur", UpdateLogik.zertifikatPasst(a, Collections.<String>emptySet(), a));
        assertFalse(UpdateLogik.zertifikatPasst(null, a, a));
    }

    @Test
    public void hex() {
        assertEquals("00ff7f80", UpdateLogik.hex(new byte[] {0, (byte) 0xff, 0x7f, (byte) 0x80}));
        assertEquals("", UpdateLogik.hex(new byte[0]));
    }
}
