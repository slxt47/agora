// Prüft die Ausrichtung einer APK nach den Regeln von `zipalign -c -P 16 4`: Daten unkomprimierter Einträge beginnen
// auf einem Vielfachen von 4 Bytes, unkomprimierte .so-Bibliotheken auf 16 KiB (Seitengröße). Googles zipalign gibt es
// für Linux nur als x86_64 – diese Prüfung läuft überall mit einem JDK ≥ 11:
//   java mobil/scripts/ZipAusrichtung.java app-release.apk
// Benutzt von mobil/scripts/release-signieren.sh (vor und nach dem Signieren). Ausgabe auf Deutsch, Code 1 bei Fehlern.
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

public class ZipAusrichtung {
    private static final int EOCD = 0x06054b50, CDH = 0x02014b50, LFH = 0x04034b50;

    public static void main(String[] args) throws IOException {
        if (args.length != 1) {
            System.err.println("Aufruf: java ZipAusrichtung.java <datei.apk>");
            System.exit(2);
        }
        try (RandomAccessFile f = new RandomAccessFile(args[0], "r")) {
            long laenge = f.length();
            // Ende des zentralen Verzeichnisses suchen (höchstens 64 KiB Kommentar)
            int fenster = (int) Math.min(laenge, 22 + 65535);
            byte[] ende = new byte[fenster];
            f.seek(laenge - fenster);
            f.readFully(ende);
            ByteBuffer e = ByteBuffer.wrap(ende).order(ByteOrder.LITTLE_ENDIAN);
            int pos = -1;
            for (int i = fenster - 22; i >= 0; i--) {
                if (e.getInt(i) == EOCD) { pos = i; break; }
            }
            if (pos < 0) fehler("kein ZIP-Verzeichnis gefunden");
            int eintraege = e.getShort(pos + 10) & 0xffff;
            long cdGroesse = e.getInt(pos + 12) & 0xffffffffL;
            long cdStart = e.getInt(pos + 16) & 0xffffffffL;
            if (cdStart == 0xffffffffL || eintraege == 0xffff) fehler("ZIP64 wird nicht erwartet");
            if (cdStart + cdGroesse > laenge) fehler("zentrales Verzeichnis außerhalb der Datei");

            byte[] cd = new byte[(int) cdGroesse];
            f.seek(cdStart);
            f.readFully(cd);
            ByteBuffer c = ByteBuffer.wrap(cd).order(ByteOrder.LITTLE_ENDIAN);
            int p = 0, unkomprimiert = 0, schlecht = 0;
            for (int n = 0; n < eintraege; n++) {
                if (c.getInt(p) != CDH) fehler("Eintrag " + n + " im Verzeichnis kaputt");
                int methode = c.getShort(p + 10) & 0xffff;
                int nameLaenge = c.getShort(p + 28) & 0xffff;
                int extraLaenge = c.getShort(p + 30) & 0xffff;
                int kommentarLaenge = c.getShort(p + 32) & 0xffff;
                long lokal = c.getInt(p + 42) & 0xffffffffL;
                String name = new String(cd, p + 46, nameLaenge, StandardCharsets.UTF_8);
                p += 46 + nameLaenge + extraLaenge + kommentarLaenge;
                if (methode != 0) continue;   // komprimierte Einträge brauchen keine Ausrichtung
                byte[] kopf = new byte[30];
                f.seek(lokal);
                f.readFully(kopf);
                ByteBuffer k = ByteBuffer.wrap(kopf).order(ByteOrder.LITTLE_ENDIAN);
                if (k.getInt(0) != LFH) fehler("lokaler Kopf von " + name + " kaputt");
                long daten = lokal + 30 + (k.getShort(26) & 0xffff) + (k.getShort(28) & 0xffff);
                int soll = name.endsWith(".so") ? 16384 : 4;
                unkomprimiert++;
                if (daten % soll != 0) {
                    schlecht++;
                    System.err.println("  nicht ausgerichtet: " + name + " (Daten bei " + daten + ", soll Vielfaches von " + soll + ")");
                }
            }
            if (schlecht > 0) fehler(schlecht + " von " + unkomprimiert + " unkomprimierten Einträgen nicht ausgerichtet");
            System.out.println("Ausrichtung ok (" + eintraege + " Einträge, " + unkomprimiert + " unkomprimiert)");
        }
    }

    private static void fehler(String text) {
        System.err.println("Ausrichtung: " + text);
        System.exit(1);
    }
}
