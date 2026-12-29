# Gruppenkasse

Rechnungen in Gruppen aufteilen, ohne dass am Ende jeder jedem ein paar Cent schuldet. Jede Person zahlt oder bekommt genau einen Betrag, und zwar an oder von einer Sammelstelle.

Die App läuft im Browser und lässt sich am Handy auf den Startbildschirm legen. Sie rechnet nur mit: Überweisungen gibt jeder selbst in der eigenen Bank frei, per QR-Code oder PayPal.Me.

## Aufbau

- `src/`: die App (React, TypeScript, Vite)
- `supabase/migrations/`: Datenbank und alle erlaubten Aktionen
- `tests/`: Prüfungen für Abrechnung und Datenschutz

Die Tabellen sind von außen nicht erreichbar. Die App ruft nur Datenbankfunktionen auf, und jede prüft zuerst, ob die angemeldete Person zur Gruppe gehört. Salden werden ausschließlich in der Datenbank berechnet. Der Supabase-Schlüssel in `src/config.ts` ist öffentlich und darf dort stehen. Geheime Schlüssel gehören nie in dieses Repository.

## Entwickeln

Braucht Node 24 und Docker.

```sh
npm ci
npx supabase@3.8.0 start   # lokale Datenbank
npm run dev                # App auf http://localhost:5173
npm test
```

Jede Änderung auf `main` wird geprüft und danach über GitHub Pages veröffentlicht. Änderungen an der Datenbank kommen als neue Datei in `supabase/migrations/` und müssen im Supabase-Projekt eigens angewendet werden.

## Android und iPhone

Dieselbe App steckt mit [Capacitor](https://capacitorjs.com) auch in `android/` und `ios/`. Unterschiede zum Browser stehen in `src/native.ts`.

```sh
npm run app                # App bauen und in beide Projekte kopieren
npx cap open android       # braucht Android Studio
npx cap open ios           # braucht einen Mac mit Xcode 27
```

GitHub baut bei jeder Änderung beide Apps, startet sie und legt die Android-Testversion beim Lauf „Android und iPhone bauen“ ab. Für die Stores fehlt noch die Signatur. Deren Schlüssel gehören nie in dieses Repository.
