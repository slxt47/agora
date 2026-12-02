package dev.slxt.agora.twa.update;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * agora: Zustand des Selbst-Updates in den SharedPreferences „agora_update“ (nur auf dem Gerät): Zeitpunkte der
 * Prüfungen, ETag der letzten Antwort, das zuletzt gefundene Release, „Später“, und ob die geladene APK mit einem
 * anderen Schlüssel signiert ist als die installierte App.
 */
final class UpdateSpeicher {
    private final SharedPreferences p;

    UpdateSpeicher(Context c) {
        p = c.getApplicationContext().getSharedPreferences("agora_update", Context.MODE_PRIVATE);
    }

    long letzterErfolg() { return p.getLong("erfolg", 0); }
    long letzterVersuch() { return p.getLong("versuch", 0); }
    String etag() { return p.getString("etag", null); }

    void versuch(long jetzt) {
        p.edit().putLong("versuch", jetzt).apply();
    }

    /** Antwort der API gespeichert (r == null: kein passendes Android-Release). */
    void erfolg(long jetzt, String etag, UpdateLogik.Release r) {
        SharedPreferences.Editor e = p.edit().putLong("erfolg", jetzt).putLong("versuch", jetzt);
        if (etag != null) e.putString("etag", etag); else e.remove("etag");
        if (r == null) {
            e.remove("version").remove("code").remove("apk").remove("groesse").remove("summen").remove("seite");
        } else {
            e.putString("version", r.version).putInt("code", r.versionCode).putString("apk", r.apkUrl)
                    .putLong("groesse", r.apkGroesse).putString("summen", r.summenUrl).putString("seite", r.seite);
        }
        e.apply();
    }

    /** Das zuletzt gefundene Release, null wenn keins bekannt ist. */
    UpdateLogik.Release bekannt() {
        String version = p.getString("version", null);
        String apk = p.getString("apk", null);
        String summen = p.getString("summen", null);
        int code = p.getInt("code", -1);
        if (version == null || apk == null || summen == null || code != UpdateLogik.versionCode(version)) return null;
        String seite = p.getString("seite", UpdateLogik.SEITE_PREFIX + "tag/android-v" + version);
        return new UpdateLogik.Release(version, code, apk, p.getLong("groesse", -1), summen, seite);
    }

    int spaeterFuer() { return p.getInt("spaeter_code", -1); }
    long spaeterBis() { return p.getLong("spaeter_bis", 0); }

    void spaeter(int code, long bis) {
        p.edit().putInt("spaeter_code", code).putLong("spaeter_bis", bis).apply();
    }

    /** Die APK dieser Version ist mit einem anderen Schlüssel signiert als die installierte App (z. B. Test-Build). */
    boolean andererSchluessel(int code) { return p.getInt("anderer_schluessel", -1) == code; }

    void andererSchluessel(int code, boolean ja) {
        if (ja) p.edit().putInt("anderer_schluessel", code).apply();
        else if (andererSchluessel(code)) p.edit().remove("anderer_schluessel").apply();
    }
}
