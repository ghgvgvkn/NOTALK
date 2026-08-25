# no.talk — mobile app (Expo)

The rider and chauffeur app. Built on the shared engine in `../engine`, so the
business rules, the silence detector and the fare maths are the same code the
tests cover — the app only draws them.

```bash
npm install
npm start          # then press i (iOS) or a (Android)
npm run typecheck
```

## The design system is the point

`src/theme/` is not decoration, it is the constraint that stops this looking
thrown together:

| File | What it fixes |
|---|---|
| `tokens.ts` | 8-point spacing, **7** type sizes (was 14 arbitrary ones), 3 elevation levels, 44pt minimum touch targets |
| `colors.ts` | semantic roles (`textSecondary`, `accentSoft`) — no component ever names a hex; night ⇄ morning is total |
| `icons.tsx` | a real 24×24 icon family at 1.75 stroke, replacing the unicode symbols (⌂ ◷ ◈ ⚙) that never aligned |

`src/components/` is the whole vocabulary: `Text` (role, never a size),
`Button` (the only gradient in the app), `Card`, `ListRow`, `Chip`, `Badge`,
`Field`, `Stat`. Screens compose these and nothing else.

## Connecting the database

`src/lib/backend.ts` picks the backend at startup:

- no credentials → `MockBackend`, the app runs end to end on demo data
- credentials present → `SupabaseBackend` against the migrations in `../supabase`

Fill in `app.json` → `expo.extra`:

```json
"extra": {
  "supabaseUrl": "https://<project>.supabase.co",
  "supabaseAnonKey": "<anon key>",
  "googleMapsKey": "<maps key>"
}
```

Nothing else changes — both satisfy the same `NoTalkBackend` contract.

## Still to build

Booking flow · map screens (Google Maps SDK) · the chauffeur side ·
the native detector adapters (mic, VAD, music gate, voice-print).
