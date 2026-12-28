// Handgeschrieben passend zu supabase/migrations/0001_init.sql.
// Sobald das Supabase-Projekt läuft, kann diese Datei mit
// `npx supabase gen types typescript --project-id <ref> > src/lib/database.types.ts`
// automatisch aktualisiert werden.

// Beliebiger JSON-Wert (jsonb-Spalten ohne festes Schema, z. B. Caches).
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Status =
  | "neu"
  | "recherchiert"
  | "kontaktiert"
  | "nachgefasst"
  | "interessiert"
  | "bereit_zu_buchen"
  | "angebot_verschickt"
  | "angebot_nachfassen"
  | "abgesagt"
  | "gebucht";

export type VenueTyp =
  | "Festival"
  | "Stadtfest"
  | "Club"
  | "Firmenevent"
  | "Hochzeit"
  | "Sonstiges";

export type EinladungZweck =
  | "einladung"
  | "passwort_reset"
  | "team_einladung"
  | "team_passwort";

export type GigAnfrageStatus = "offen" | "bestaetigt" | "abgesagt";
export type GigAntwort = "kann" | "kann_nicht";

export type ProduktionStep =
  | "Jam"
  | "Strukturiert"
  | "Aufnahmen"
  | "Bearbeiten"
  | "Mixen"
  | "Mastern"
  | "Veröffentlichen";
export type ProduktionRecording = "Vox" | "Keys" | "Gitarre" | "Drums" | "Sample";

// Ein Ansprechpartner vor Ort bei einem gebuchten Auftritt (venues.gig_ansprechpartner, jsonb-Liste).
export type GigAnsprechpartner = {
  rolle: string;
  name: string;
  telefon: string;
};

// Eine Pause innerhalb einer Setliste (setlisten.pausen, jsonb-Liste): X Minuten
// nach dem Song mit 0-basiertem Index nach_index. Trennt die Setliste in "Sets".
export type SetlistPause = {
  nach_index: number;
  minuten: number;
};

// Eine Zeile im Angebot: Freitext plus Betrag (netto bzw. bei
// Kleinunternehmern der Endbetrag). Bewusst schlank - Band-Angebote haben
// typischerweise wenige Posten (Auftritt, Anfahrt, Technik).
export type AngebotPosition = {
  beschreibung: string;
  betrag: number;
  // Eventualposition: Preis wird ausgewiesen, zählt aber NICHT in den
  // Gesamtbetrag (z. B. "jede weitere Stunde Spielzeit"). Fehlt das Feld bei
  // älteren Angeboten, gilt die Position als normal.
  optional?: boolean;
};

export type AngebotStatus = "entwurf" | "versendet" | "angenommen" | "abgelehnt";

export type RechnungStatus = "entwurf" | "versendet" | "bezahlt" | "storniert";

export type BelegKategorie =
  | "fahrt"
  | "technik"
  | "proberaum"
  | "merch_einkauf"
  | "gema"
  | "verpflegung"
  | "sonstiges";

// Textfelder eines Angebots, für die es Bausteine gibt.
export type AngebotBausteinFeld =
  | "einleitung"
  | "zahlungsbedingungen"
  | "nachbemerkung";

export type TerminTyp = "probe" | "konzertmoeglichkeit" | "event";
export type TerminWiederholung =
  | "einmalig"
  | "woechentlich"
  | "zweiwoechentlich"
  | "monatlich";

// So in band_emails.anhaenge (jsonb) und beim Versand genutzt - url ist die
// öffentliche Supabase-Storage-URL, direkt als nodemailer-Attachment-Pfad
// und (bei Bildern) als <img src> in der HTML-Mail verwendbar.
// So wird ein Anhang gespeichert: als Storage-Pfad im privaten Bucket, NICHT
// als URL. Öffentliche URLs wären dauerhaft abrufbar; Download-Links entstehen
// erst beim Anzeigen als kurzlebige signierte URL (siehe EmailAnhangAnzeige).
export type EmailAnhang = {
  dateiname: string;
  pfad: string;
};

// Anzeige-Variante: um eine frisch signierte, zeitlich begrenzte URL ergänzt.
export type EmailAnhangAnzeige = EmailAnhang & {
  url: string;
};

export interface Database {
  public: {
    Tables: {
      bands: {
        Row: {
          id: string;
          name: string;
          genre: string | null;
          gagenrahmen_min: number | null;
          gagenrahmen_max: number | null;
          kontakt_email: string | null;
          epk_link: string | null;
          // Storage-Pfad im öffentlichen Bild-Bucket; Logo der Team-App und
          // Icon auf dem Home-Bildschirm.
          logo_pfad: string | null;
          // false = niemand kann sich mehr selbst eintragen; bestehende Mitglieder
          // melden sich weiter an (auch auf neuen Geraeten).
          registrierung_offen: boolean;
          // Briefkopf-/Fußdaten für Angebote.
          absender_name: string | null;
          absender_strasse: string | null;
          absender_plz: string | null;
          absender_ort: string | null;
          absender_telefon: string | null;
          bank_inhaber: string | null;
          iban: string | null;
          bic: string | null;
          bank_name: string | null;
          steuernummer: string | null;
          ust_id: string | null;
          // 0 = Kleinunternehmer (§ 19 UStG), sonst 7 oder 19.
          ust_satz: number;
          created_at: string;
          user_id: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["bands"]["Row"]> & {
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["bands"]["Row"]>;
        Relationships: [];
      };
      venues: {
        Row: {
          id: string;
          name: string;
          typ: VenueTyp | null;
          ort: string | null;
          region: string | null;
          strasse: string | null;
          website: string | null;
          instagram: string | null;
          tiktok: string | null;
          facebook: string | null;
          ansprechpartner: string | null;
          email: string | null;
          telefon: string | null;
          quelle: string | null;
          notizen: string | null;
          veranstaltungsdatum: string | null;
          gig_einlass: string | null;
          gig_soundcheck: string | null;
          gig_beginn: string | null;
          gig_treffen_proberaum: string | null;
          gig_zeiten_notiz: string | null;
          gig_logistik: string | null;
          gig_kontakt_name: string | null;
          gig_kontakt_telefon: string | null;
          gig_ende: string | null;
          gig_ansprechpartner: GigAnsprechpartner[];
          gig_setliste_id: string | null;
          // Koordinaten für die Umkreissuche (Migration 0047), per Geokodierung
          // oder aus Google-Maps-Treffern. geokodiert_am = letzter Versuch,
          // auch ein erfolgloser.
          lat: number | null;
          lng: number | null;
          geokodiert_am: string | null;
          created_at: string;
          updated_at: string;
          user_id: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["venues"]["Row"]> & {
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["venues"]["Row"]>;
        Relationships: [];
      };
      venue_band_status: {
        Row: {
          id: string;
          venue_id: string;
          band_id: string;
          status: Status;
          letzter_kontakt_am: string | null;
          naechster_follow_up_am: string | null;
        };
        Insert: Partial<
          Database["public"]["Tables"]["venue_band_status"]["Row"]
        > & {
          venue_id: string;
          band_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["venue_band_status"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "venue_band_status_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "venue_band_status_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      band_materialien: {
        Row: {
          id: string;
          band_id: string;
          titel: string;
          url: string;
          typ: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["band_materialien"]["Row"]> & {
          band_id: string;
          titel: string;
          url: string;
        };
        Update: Partial<Database["public"]["Tables"]["band_materialien"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "band_materialien_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      band_email_konten: {
        Row: {
          id: string;
          band_id: string;
          absender_name: string | null;
          email_adresse: string | null;
          passwort: string | null;
          smtp_host: string | null;
          smtp_port: number | null;
          smtp_ssl: boolean;
          imap_host: string | null;
          imap_port: number | null;
          imap_ssl: boolean;
          aktualisiert_am: string;
        };
        Insert: Partial<
          Database["public"]["Tables"]["band_email_konten"]["Row"]
        > & {
          band_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["band_email_konten"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "band_email_konten_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: true;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      band_emails: {
        Row: {
          id: string;
          band_id: string;
          venue_id: string | null;
          richtung: "gesendet" | "empfangen";
          von: string | null;
          an: string | null;
          betreff: string | null;
          text_inhalt: string | null;
          imap_uid: string | null;
          zeitpunkt: string;
          anhaenge: EmailAnhang[] | null;
        };
        Insert: Partial<Database["public"]["Tables"]["band_emails"]["Row"]> & {
          band_id: string;
          richtung: "gesendet" | "empfangen";
        };
        Update: Partial<Database["public"]["Tables"]["band_emails"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "band_emails_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "band_emails_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
        ];
      };
      email_vorlagen: {
        Row: {
          id: string;
          band_id: string;
          name: string;
          betreff: string;
          inhalt: string;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["email_vorlagen"]["Row"]> & {
          band_id: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["email_vorlagen"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "email_vorlagen_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      band_dokument_typen: {
        Row: {
          id: string;
          band_id: string;
          name: string;
          erstellt_am: string;
          datei_pfad: string | null;
          dateiname: string | null;
        };
        Insert: Partial<
          Database["public"]["Tables"]["band_dokument_typen"]["Row"]
        > & {
          band_id: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["band_dokument_typen"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "band_dokument_typen_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      venue_band_dokumente: {
        Row: {
          id: string;
          venue_id: string;
          band_id: string;
          dokument_typ_id: string;
          versendet_am: string | null;
        };
        Insert: Partial<
          Database["public"]["Tables"]["venue_band_dokumente"]["Row"]
        > & {
          venue_id: string;
          band_id: string;
          dokument_typ_id: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["venue_band_dokumente"]["Row"]
        >;
        Relationships: [
          {
            foreignKeyName: "venue_band_dokumente_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "venue_band_dokumente_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "venue_band_dokumente_dokument_typ_id_fkey";
            columns: ["dokument_typ_id"];
            isOneToOne: false;
            referencedRelation: "band_dokument_typen";
            referencedColumns: ["id"];
          },
        ];
      };
      venue_band_protokoll: {
        Row: {
          id: string;
          venue_id: string;
          band_id: string;
          typ: string;
          text: string | null;
          erstellt_am: string;
        };
        Insert: Partial<
          Database["public"]["Tables"]["venue_band_protokoll"]["Row"]
        > & {
          venue_id: string;
          band_id: string;
          typ: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["venue_band_protokoll"]["Row"]
        >;
        Relationships: [
          {
            foreignKeyName: "venue_band_protokoll_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "venue_band_protokoll_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      band_mitglieder: {
        Row: {
          id: string;
          band_id: string;
          name: string;
          push_endpoint: string | null;
          push_p256dh: string | null;
          push_auth: string | null;
          // scrypt-Hash des selbst vergebenen Passworts; null bei Mitgliedern
          // aus der Zeit vor der Umstellung (setzen es bei naechster Anmeldung).
          passwort_hash: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["band_mitglieder"]["Row"]> & {
          band_id: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["band_mitglieder"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "band_mitglieder_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      rechnungen: {
        Row: {
          id: string;
          band_id: string;
          venue_id: string | null;
          angebot_id: string | null;
          storno_von: string | null;
          nummer: string;
          datum: string;
          leistungsdatum: string | null;
          faellig_am: string | null;
          bezahlt_am: string | null;
          empfaenger_name: string;
          empfaenger_ansprechpartner: string | null;
          empfaenger_strasse: string | null;
          empfaenger_plz: string | null;
          empfaenger_ort: string | null;
          titel: string;
          einleitung: string | null;
          positionen: AngebotPosition[];
          ust_satz: number;
          zahlungsbedingungen: string | null;
          nachbemerkung: string | null;
          status: RechnungStatus;
          pdf_pfad: string | null;
          pdf_dateiname: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["rechnungen"]["Row"]> & {
          band_id: string;
          nummer: string;
        };
        Update: Partial<Database["public"]["Tables"]["rechnungen"]["Row"]>;
        Relationships: [];
      };
      belege: {
        Row: {
          id: string;
          band_id: string;
          datum: string;
          betrag: number;
          haendler: string | null;
          beschreibung: string | null;
          kategorie: BelegKategorie;
          mitglied_id: string | null;
          mitglied_name: string | null;
          erstattet_am: string | null;
          datei_pfad: string | null;
          datei_typ: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["belege"]["Row"]> & {
          band_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["belege"]["Row"]>;
        Relationships: [];
      };
      gagen_anteile: {
        Row: {
          id: string;
          band_id: string;
          rechnung_id: string;
          mitglied_id: string | null;
          mitglied_name: string;
          betrag: number;
          ausgezahlt_am: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["gagen_anteile"]["Row"]> & {
          band_id: string;
          rechnung_id: string;
          mitglied_name: string;
        };
        Update: Partial<Database["public"]["Tables"]["gagen_anteile"]["Row"]>;
        Relationships: [];
      };
      nutzer_freigaben: {
        Row: {
          user_id: string;
          benutzername: string;
          akquise: boolean;
          emails_lesen: boolean;
          emails_senden: boolean;
          angebote_ansehen: boolean;
          angebote_bearbeiten: boolean;
          kalender: boolean;
          setlisten: boolean;
          merch: boolean;
          produktion: boolean;
          buchhaltung_ansehen: boolean;
          buchhaltung_bearbeiten: boolean;
          erstellt_am: string;
          aktualisiert_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["nutzer_freigaben"]["Row"]> & {
          user_id: string;
          benutzername: string;
        };
        Update: Partial<Database["public"]["Tables"]["nutzer_freigaben"]["Row"]>;
        Relationships: [];
      };
      einladungen: {
        Row: {
          id: string;
          // SHA-256-Hash des Einmal-Tokens; der Klartext steht nur im Link.
          token_hash: string;
          zweck: EinladungZweck;
          user_id: string | null;
          // Team-App-Links: Band bzw. betroffenes Mitglied (team_passwort).
          band_id: string | null;
          mitglied_id: string | null;
          erstellt_am: string;
          laeuft_ab: string;
          verbraucht_am: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["einladungen"]["Row"]> & {
          token_hash: string;
          zweck: EinladungZweck;
          laeuft_ab: string;
        };
        Update: Partial<Database["public"]["Tables"]["einladungen"]["Row"]>;
        Relationships: [];
      };
      gig_anfragen: {
        Row: {
          id: string;
          venue_id: string;
          band_id: string;
          status: GigAnfrageStatus;
          erstellt_am: string;
          abgeschlossen_am: string | null;
        };
        Insert: Partial<Database["public"]["Tables"]["gig_anfragen"]["Row"]> & {
          venue_id: string;
          band_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["gig_anfragen"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "gig_anfragen_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "gig_anfragen_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      gig_antworten: {
        Row: {
          id: string;
          anfrage_id: string;
          mitglied_id: string;
          antwort: GigAntwort;
          beantwortet_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["gig_antworten"]["Row"]> & {
          anfrage_id: string;
          mitglied_id: string;
          antwort: GigAntwort;
        };
        Update: Partial<Database["public"]["Tables"]["gig_antworten"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "gig_antworten_anfrage_id_fkey";
            columns: ["anfrage_id"];
            isOneToOne: false;
            referencedRelation: "gig_anfragen";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "gig_antworten_mitglied_id_fkey";
            columns: ["mitglied_id"];
            isOneToOne: false;
            referencedRelation: "band_mitglieder";
            referencedColumns: ["id"];
          },
        ];
      };
      band_songs: {
        Row: {
          id: string;
          band_id: string;
          titel: string;
          interpret: string | null;
          dauer_sekunden: number | null;
          // Songtext zum Mitlesen auf der Buehne (Quelle: lrclib.net).
          songtext: string | null;
          // Zeitsynchrone Fassung im LRC-Format ("[mm:ss.xx]Zeile"), falls
          // vorhanden - fuer den mitlaufenden Text auf der Buehne.
          songtext_sync: string | null;
          // Selbst eingelernte Zeiten (gleiche Form wie songtext_sync). Sind
          // sie gesetzt, gelten sie statt der Fassung von lrclib.
          songtext_sync_eigen: string | null;
          // Schnellkorrektur: Verschiebung in Millisekunden und Tempo in
          // Prozent (100 = unveraendert, hoeher = Zeilen kommen frueher).
          songtext_versatz_ms: number;
          songtext_tempo: number;
          // Wann zuletzt gesucht wurde - unterscheidet "nie gesucht" (null) von
          // "gesucht, nichts gefunden" (gesetzt, songtext null).
          songtext_geholt_am: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["band_songs"]["Row"]> & {
          band_id: string;
          titel: string;
        };
        Update: Partial<Database["public"]["Tables"]["band_songs"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "band_songs_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      setlisten: {
        Row: {
          id: string;
          band_id: string;
          name: string;
          pausen: SetlistPause[];
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["setlisten"]["Row"]> & {
          band_id: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["setlisten"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "setlisten_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      setlist_eintraege: {
        Row: {
          id: string;
          setlist_id: string;
          song_id: string;
          position: number;
        };
        Insert: Partial<
          Database["public"]["Tables"]["setlist_eintraege"]["Row"]
        > & {
          setlist_id: string;
          song_id: string;
          position: number;
        };
        Update: Partial<Database["public"]["Tables"]["setlist_eintraege"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "setlist_eintraege_setlist_id_fkey";
            columns: ["setlist_id"];
            isOneToOne: false;
            referencedRelation: "setlisten";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "setlist_eintraege_song_id_fkey";
            columns: ["song_id"];
            isOneToOne: false;
            referencedRelation: "band_songs";
            referencedColumns: ["id"];
          },
        ];
      };
      // Werbewiderspruch (DSGVO Art. 21) - pro Band. email/name/ort sind
      // kleingeschrieben und ohne Rand-Leerzeichen gespeichert, damit der
      // Vergleich direkt darueber laufen kann.
      sperrliste: {
        Row: {
          id: string;
          band_id: string;
          venue_id: string | null;
          email: string | null;
          name: string | null;
          ort: string | null;
          grund: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["sperrliste"]["Row"]> & {
          band_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["sperrliste"]["Row"]>;
        Relationships: [];
      };
      geo_cache: {
        Row: {
          schluessel: string;
          lat: number | null;
          lng: number | null;
          anzeige: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["geo_cache"]["Row"]> & {
          schluessel: string;
        };
        Update: Partial<Database["public"]["Tables"]["geo_cache"]["Row"]>;
        Relationships: [];
      };
      recherche_cache: {
        Row: {
          schluessel: string;
          antwort: Json;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["recherche_cache"]["Row"]> & {
          schluessel: string;
          antwort: Json;
        };
        Update: Partial<Database["public"]["Tables"]["recherche_cache"]["Row"]>;
        Relationships: [];
      };
      produktionen: {
        Row: {
          id: string;
          band_id: string;
          name: string;
          datum: string;
          step: string | null;
          recordings: string[];
          // Prioritaets-Note 1-6 (Schulnoten): steuert die Sortierung, 1 oben.
          // null = noch nicht bewertet (steht in der Liste ganz oben).
          note: number | null;
          // Gesetzt, sobald die Produktion in den Songkatalog übernommen wurde.
          song_id: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["produktionen"]["Row"]> & {
          band_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["produktionen"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "produktionen_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "produktionen_song_id_fkey";
            columns: ["song_id"];
            isOneToOne: false;
            referencedRelation: "band_songs";
            referencedColumns: ["id"];
          },
        ];
      };
      kalender_termine: {
        Row: {
          id: string;
          band_id: string;
          typ: TerminTyp;
          titel: string;
          datum: string;
          datum_bis: string | null;
          uhrzeit: string | null;
          ort: string | null;
          notiz: string | null;
          wiederholung: TerminWiederholung;
          wiederholung_bis: string | null;
          // Daten, an denen ein Serien-Vorkommen ausfällt ("nur diesen
          // Termin löschen") - die Kalender-Expansion überspringt sie.
          ausnahmen: string[];
          erstellt_am: string;
        };
        Insert: Partial<
          Database["public"]["Tables"]["kalender_termine"]["Row"]
        > & {
          band_id: string;
          typ: TerminTyp;
          titel: string;
          datum: string;
        };
        Update: Partial<Database["public"]["Tables"]["kalender_termine"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "kalender_termine_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      termin_antworten: {
        Row: {
          id: string;
          termin_id: string;
          mitglied_id: string;
          vorkommen_datum: string;
          antwort: GigAntwort;
          beantwortet_am: string;
        };
        Insert: Partial<
          Database["public"]["Tables"]["termin_antworten"]["Row"]
        > & {
          termin_id: string;
          mitglied_id: string;
          vorkommen_datum: string;
          antwort: GigAntwort;
        };
        Update: Partial<Database["public"]["Tables"]["termin_antworten"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "termin_antworten_termin_id_fkey";
            columns: ["termin_id"];
            isOneToOne: false;
            referencedRelation: "kalender_termine";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "termin_antworten_mitglied_id_fkey";
            columns: ["mitglied_id"];
            isOneToOne: false;
            referencedRelation: "band_mitglieder";
            referencedColumns: ["id"];
          },
        ];
      };
      termin_songs: {
        Row: {
          id: string;
          termin_id: string;
          vorkommen_datum: string;
          // Genau eine der drei Referenzen ist gesetzt (Check-Constraint):
          // Katalog-Song, Produktion oder Setliste.
          song_id: string | null;
          produktion_id: string | null;
          setliste_id: string | null;
          position: number;
        };
        Insert: Partial<Database["public"]["Tables"]["termin_songs"]["Row"]> & {
          termin_id: string;
          vorkommen_datum: string;
          position: number;
        };
        Update: Partial<Database["public"]["Tables"]["termin_songs"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "termin_songs_termin_id_fkey";
            columns: ["termin_id"];
            isOneToOne: false;
            referencedRelation: "kalender_termine";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "termin_songs_song_id_fkey";
            columns: ["song_id"];
            isOneToOne: false;
            referencedRelation: "band_songs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "termin_songs_produktion_id_fkey";
            columns: ["produktion_id"];
            isOneToOne: false;
            referencedRelation: "produktionen";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "termin_songs_setliste_id_fkey";
            columns: ["setliste_id"];
            isOneToOne: false;
            referencedRelation: "setlisten";
            referencedColumns: ["id"];
          },
        ];
      };
      angebote: {
        Row: {
          id: string;
          band_id: string;
          venue_id: string | null;
          nummer: string;
          datum: string;
          gueltig_bis: string | null;
          empfaenger_name: string;
          empfaenger_ansprechpartner: string | null;
          empfaenger_strasse: string | null;
          empfaenger_plz: string | null;
          empfaenger_ort: string | null;
          titel: string;
          einleitung: string | null;
          positionen: AngebotPosition[];
          ust_satz: number;
          zahlungsbedingungen: string | null;
          nachbemerkung: string | null;
          status: AngebotStatus;
          pdf_pfad: string | null;
          pdf_dateiname: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["angebote"]["Row"]> & {
          band_id: string;
          nummer: string;
        };
        Update: Partial<Database["public"]["Tables"]["angebote"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "angebote_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "angebote_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
        ];
      };
      merch_artikel: {
        Row: {
          id: string;
          band_id: string;
          kategorie: string;
          name: string;
          variante: string;
          bestand: number;
          mindestbestand: number;
          notiz: string | null;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["merch_artikel"]["Row"]> & {
          band_id: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["merch_artikel"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "merch_artikel_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      merch_vorlagen: {
        Row: {
          id: string;
          band_id: string;
          artikel_id: string | null;
          titel: string;
          dateiname: string;
          pfad: string;
          ist_bild: boolean;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["merch_vorlagen"]["Row"]> & {
          band_id: string;
          dateiname: string;
          pfad: string;
        };
        Update: Partial<Database["public"]["Tables"]["merch_vorlagen"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "merch_vorlagen_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "merch_vorlagen_artikel_id_fkey";
            columns: ["artikel_id"];
            isOneToOne: false;
            referencedRelation: "merch_artikel";
            referencedColumns: ["id"];
          },
        ];
      };
      angebot_bausteine: {
        Row: {
          id: string;
          band_id: string;
          feld: AngebotBausteinFeld;
          titel: string;
          text: string;
          ist_standard: boolean;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["angebot_bausteine"]["Row"]> & {
          band_id: string;
          feld: AngebotBausteinFeld;
        };
        Update: Partial<Database["public"]["Tables"]["angebot_bausteine"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "angebot_bausteine_band_id_fkey";
            columns: ["band_id"];
            isOneToOne: false;
            referencedRelation: "bands";
            referencedColumns: ["id"];
          },
        ];
      };
      mitglied_urlaube: {
        Row: {
          id: string;
          mitglied_id: string;
          von: string;
          bis: string;
          erstellt_am: string;
        };
        Insert: Partial<Database["public"]["Tables"]["mitglied_urlaube"]["Row"]> & {
          mitglied_id: string;
          von: string;
          bis: string;
        };
        Update: Partial<Database["public"]["Tables"]["mitglied_urlaube"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "mitglied_urlaube_mitglied_id_fkey";
            columns: ["mitglied_id"];
            isOneToOne: false;
            referencedRelation: "band_mitglieder";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
}
