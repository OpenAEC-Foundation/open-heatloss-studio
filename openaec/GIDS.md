# Een app overzetten: voor de agent

Je kreeg een issue: *alles is een opdracht* of *`.ifcx` zonder verlies*. Aan het eind staat er een pull request die iemand alleen
nog hoeft te mergen. Dit document zegt hoe. In een app die het al overnam heet het `openaec/GIDS.md`.

## Zo werk je

- **Stel geen vragen.** Wat te kiezen valt, staat onder [Al besloten](#al-besloten). Staat het er niet, neem dan de eenvoudigste
  oplossing die niets van een gebruiker kwijtmaakt, en schrijf in de pull request wat je koos.
- **Klaar is als de [controles](#controleren) groen zijn**, niet als de code er staat. Draai ze zelf.
- **Is de app te groot voor één keer?** Maak dan af wat er is: elke knop die nog geen opdracht is, staat met reden in
  `src/module/buttons.txt`, en de rest werkt helemaal. Begin met het document en alles wat het wijzigt; dan rapporten en export. Zo is de pull request altijd te mergen. Schrijf `Part of #…` in plaats van
  `Closes #…`, en wat er nog moet.
- **Kijk eerst wat er al loopt.** Staat er een open pull request of een branch voor dit issue, ga daarop verder of zeg in het issue
  dat het al gebeurt. Bouw het niet nog een keer.
- **Doe je beide issues, begin dan met `.ifcx`.** Ongedaan maken en werken zonder venster gebruiken hem. Het mag in één pull request.
- Volg de `AGENTS.md`, `CLAUDE.md` en `CONTRIBUTING.md` van de app. Die gaan over hoe je daar werkt; dit gaat over wat er komt.

## 1. Klaarzetten

De Blueprint is alleen te zien voor leden van de organisatie. Haal hem op naast de app, niet erin:

```bash
gh repo clone OpenAEC-Foundation/OpenAEC-Blueprint ../OpenAEC-Blueprint -- --depth 1
python ../OpenAEC-Blueprint/scripts/take_over.py . --app <app> --name "<naam>"
```

Op Linux en macOS heet `python` vaak `python3`. `<app>` is het voorvoegsel van de tools in het issue: bij `ecoscore_command_run` is dat `ecoscore`. Het script zet dit neer:

| Waar | Wat | Van wie |
|---|---|---|
| `openaec/crates` | De crates `openaec-command`, `openaec-file` en `openaec-session` | Blueprint |
| `openaec/check` | De controles en `shared.ifcx` | Blueprint |
| `openaec/GIDS.md`, `openaec/taken-over.json` | Dit document, en uit welke commit alles komt | Blueprint |
| `src/openaec-kit`, `src-tauri/src/openaec_agent.rs`, `src-tauri/openaec_bundle.rs` | Bij een webscherm: opdrachten, bestanden en de AI in de open app | Blueprint |
| `src/module`, `src-tauri/src/tool.rs`, `src-tauri/src/bin/<app>-cli.rs` | Bij een webscherm: een begin | **jou** |

Staat het scherm in een andere map, zoals `frontend/` of `packages/desktop/`, dan vindt het script die zelf; `src/…` hieronder is daar. Vindt het
de verkeerde, geef hem dan mee met `--web`. Het script zegt ook welke regels je in `Cargo.toml` en `build.rs` zet. Een app die alleen in de
browser draait, krijgt een klein programma in `cli/`.

Verander niets aan wat van de Blueprint is: de volgende keer schrijft het script daar overheen. Klopt er iets niet, meld dat dan in
een issue in de Blueprint. Het hele antwoord op *hoe hoort het* staat daar in `docs/opdrachten.md` en `docs/ifcx.md`.

Waar staat het document terwijl iemand eraan werkt? In TypeScript, zoals een store in de webview: volg dan [2a](#2a-het-document-staat-in-typescript), ook als
de app in Rust rekent. In Rust, met een scherm in Rust: volg [2b](#2b-het-document-staat-in-rust).

## 2a. Het document staat in TypeScript

De open app en het programma zonder venster gebruiken dezelfde module, `src/module/module.ts`. Zonder venster draait die in de motor van
Chrome, die in het programma zit: de gebruiker heeft geen Node nodig.

1. **Het document.** `module.ts` heeft het hele document in één variabele, met `create`, `open`, `write` en `run`. Verhuis de logica die
   nu in componenten, hooks en stores staat daarheen. Een store van het scherm leest het document uit de module en houdt er zelf
   geen tweede van bij.
2. **Lezen en schrijven.** `write("ifcx")` en `open(text, "ifcx")`; zie [Het bestand](#3-het-bestand). Zegt elk veld van een attribuut iets op
   zichzelf, zoals de naam en de opdrachtgever van een project, zet dat attribuut dan in `export const separate = ["openaec::stair::project"]`:
   dan kunnen twee mensen er elk een wijzigen. Een ouder formaat van de app
   gaat door dezelfde functies, met zijn eigen `kind`. Een bestand dat geen tekst is, komt binnen als `data:;base64,…`.
3. **De lijst.** Alle opdrachten staan in `src/module/commands.json`: naam, uitleg en zoekwoorden in het Engels, `params` als JSON
   Schema met `additionalProperties: false`. `changes` is waar als de opdracht het document wijzigt. `needsApp` is alleen waar voor iets
   op het scherm zelf. Heeft een opdracht een bestand nodig, geef `path` dan `"format": "save:pdf"` of `"format": "open:csv"`: een
   persoon krijgt dan een venster om het te kiezen, een AI geeft het pad mee. Schrijft de opdracht een bestand, geef hem dan ook
   `overwrite` (`boolean`). Komt de opdracht uit een tekstveld of schuifregelaar, zet er dan `"typing": true` bij: snel achter
   elkaar is dan één stap terug.
4. **De knoppen.** Elke knop, sneltoets en menukeuze doet `runCommand("groep.naam", { … })` uit `src/openaec-kit/session.ts`. Een
   opdracht met `needsApp` meld je aan met `onCommand("view.zoomIn", (params, by, host) => …)`. Schrijft die een bestand, gebruik dan de
   `host` die je daar krijgt: die weet of een persoon of een AI het vroeg. Start één keer:

   ```ts
   await startSession({ commands, module, kinds: ["ifcx", "oeco"], mayDrop, say });
   await startAgent();
   ```

   Heeft de app een tabblad per document, geef dan ook `tabs: true` mee, en zet in de lijst een opdracht `document.select` met `needsApp` en
   een verplichte `index`. `getState().documents` zijn de tabbladen, elk met zijn eigen ongedaan maken, en `front` is het `id` van het
   voorste (`null` als het laatste dicht is). Met `name` zeg je hoe een tabblad heet. De module houdt alleen het voorste document vast.

   De meldingen die `say` krijgt zijn Engels. Heeft de app meer talen, vertaal dan de meldingen met een `about`.

   `subscribe` en `getState` zeggen welk bestand open is, of er iets niet bewaard is en of er iets ongedaan te maken is. Haal de eigen
   code voor openen, opslaan en ongedaan maken weg. Slaat de app zelf op, doe dan `runCommand("file.save")` als `getState().path` er is en
   `unsaved` waar is. Herstelt hij werk na een crash, bewaar dan wat `snapshot()` geeft waar de app zijn eigen dingen bewaart, en geef het
   na een herstart aan `restore(…)`.
5. **Bestanden.** Een opdracht die een bestand schrijft of leest, gebruikt `host` uit `src/openaec-kit/host.ts`, ook voor een export:
   `await host.writeBytes(params.path, "pdf", bytes)`. Dat werkt in de app, in de browser en zonder venster.
6. **De backend.** In `src-tauri`:
   - `Cargo.toml` en `build.rs`: de regels die het script liet zien. Zegt `cargo` *failed to select a version for `icu_locale_core`*, draai
     dan het `cargo update` dat het script noemt: de app had oudere versies vastgezet dan de motor nodig heeft;
   - heeft de app alleen een `main.rs`, verhuis de inhoud dan eerst naar `pub fn run()` in `lib.rs`: het programma zonder venster heeft die nodig;
   - `lib.rs`, als eerste regel van `run()`: `if let Some(code) = openaec_command::cli::hand_over(tool::APP) { std::process::exit(code) }`. Een
     AppImage is één bestand en is daarmee ook de opdrachtregel;
   - `lib.rs`: `pub mod tool; mod openaec_agent;`, `.manage(openaec_agent::AgentState::default())`, alle opdrachten uit
     `openaec_agent.rs` in `generate_handler!`, en `AgentState::stop` bij `RunEvent::Exit`;
   - voor een app die op macOS gesigneerd wordt: het recht `com.apple.security.cs.allow-jit` in de entitlements;
   - in `package.json`: `esbuild`, `html2canvas`, `@tauri-apps/api` en `@tauri-apps/plugin-dialog`. Die laatste vraagt ook de Rust-kant,
     `tauri-plugin-dialog`, en `dialog:default` in de rechten.
7. **Verbinden met AI.** Een venster met `agentInfo()` en `agentSettings()` uit `src/openaec-kit/agent.ts`: mag een AI erin, welke mappen, en wat
   er gebeurt als de app dicht is. Beslist de launcher (`launcher: true`), dan toon je het alleen. Bovenaan staat een zin om te kopiëren,
   *Koppel jezelf aan \<app>. Voer dit uit:* met `connect` uit `agentInfo()`: een AI-assistent die dat krijgt, koppelt zichzelf. Een voorbeeld staat in de Blueprint:
   `style-book/project-templates/Tauri+React/src/components/ai/AiDialog.tsx`.

Rekent de app in Rust? Geef dat dan door in `call` in `src-tauri/src/tool.rs`, en roep het in de module aan met
`await host.call("naam", invoer)`. Dat werkt in de app en zonder venster. Heeft de app ook een versie in de browser, zeg dan met
`callInBrowser` hoe het daar gaat. Een kern die al WebAssembly is, kan de module gewoon laden.

## 2b. Het document staat in Rust

1. Maak een crate voor de module, zonder venster. Ze implementeert `openaec_session::Module`: `create`, `open`, `write` en `run`.
   De lijst van opdrachten is een functie die `Vec<openaec_command::Command>` geeft. `crates/openaec-module` in de Blueprint is het voorbeeld.
2. Een programma `<app>-cli` van drie regels: `openaec_command::cli::main(&tool, args)`, met als `headless` een
   `openaec_session::Session`. Zet het in het installatieprogramma, naast de app.
3. De open app start `openaec_command::link::Server` en voert een verzoek uit als een klik op de knop. Openen en opslaan gaan met
   `openaec_file::read` en `openaec_file::save`. Het voorbeeld is `src/bin/blueprint/commands.rs` in de Blueprint.
4. Elke knop en sneltoets geeft een opdracht. Zet er een test bij zoals `scripts/check_commands.py` in de Blueprint.

## 3. Het bestand

`openaec-file` zorgt dat niets verdwijnt en dat het werk van een ander blijft staan. Jij schrijft alleen op wat de app zelf weet:

1. **Zoek de woorden.** In [ifcx-schema](https://github.com/OpenAEC-Foundation/ifcx-schema) staan de gedeelde begrippen (`parts/`) en die van IFC
   (`upstream/`). Bestaat een begrip al, gebruik het. Alles wat alleen deze app nodig heeft, heet `openaec::<app>::<begrip>`.
2. **Elk ding een eigen node**, met een eigen attribuut per begrip. Nooit het hele project als één blok of als tekst in één
   attribuut: dan kan geen andere app er iets mee, en botsen twee mensen altijd.
3. **Een pad is een UUID** die bij het ding hoort en in het document staat. Geen volgnummer, en niet bij elke keer schrijven een nieuwe.
   Elementen van een lijst hebben een `id`. In TypeScript geeft `newId()` uit `src/openaec-kit/ids.ts` een nieuwe, en `idFrom(oud, waarbinnen)` een
   vaste voor een ouder bestand: opent een script dat bestand twee keer, dan zijn de ids gelijk. Geef als `waarbinnen` het id van het
   document met het soort ding, zoals `` `${project.id} wall` ``: anders krijgen taak 1 en wand 1 hetzelfde pad.
4. **Schrijf altijd hetzelfde.** Hetzelfde document geeft dezelfde tekst: geen datum van nu, geen toeval, een vaste volgorde.
5. **Zet de definities erbij.** De definities van je eigen begrippen staan in `schemas` van elk bestand, en in `imports` staat de release van
   ifcx-schema die de app gebruikt. Zet dezelfde definities in ifcx-schema, in `parts/<repo>.ifcx`; dat gaat daar rechtstreeks naar `main`,
   zonder pull request, als `python scripts/harmonize.py --controle` slaagt. Wijzig daar alleen je eigen bestand. Heb je geen schrijfrecht,
   zet het bestand dan als bijlage in de pull request en zeg dat erbij; het werkt ook zonder, want de definities staan in het bestand zelf.

   Kijk in de laatste release welke begrippen er zijn, niet in `main`: die loopt voor. Een gedeeld begrip dat alleen in `main` staat, zet je
   dus ook in `schemas`.

   ```bash
   gh release view -R OpenAEC-Foundation/ifcx-schema --json tagName --jq .tagName
   gh release download -R OpenAEC-Foundation/ifcx-schema -p openaec.ifcx
   ```
6. **Lees ruim.** In het bestand staan ook dingen van anderen: nodes, attributen en velden die je niet kent, ook in een lijst en ook in een
   bestand dat jouw app al eens opsloeg. Sla ze over; `openaec-file` bewaart ze. Weiger alleen een bestand dat geen IFCX is, of waarin
   jouw eigen gegevens stuk zijn.
7. **Een bestand van een ander opent.** Staat er niets van jouw app in, dan is het een leeg document. Opslaan zet jouw deel erbij, in
   hetzelfde bestand.
8. **Een lijst is één waarde.** Kent de app een deel van een gedeelde lijst niet, schrijf dat deel dan terug zoals het was.
9. **Elke weg naar een bestand is dezelfde.** Ook automatisch opslaan, herstel na een crash en *Opslaan als* gaan door `openaec-file`.
10. **Wat de gebruiker ziet, is geen pad.** Een nummer zoals `0.01`, waar andere bestanden naar verwijzen, is een gewoon attribuut. Het pad is
    een UUID die je maakt van het soort ding en dat nummer (`idFrom`), en een verwijzing tussen dingen is het pad van het andere.
11. **De volgorde staat in `children`.** Is de volgorde van een lijst van belang, schrijf en lees hem dan in de volgorde van `children`, niet in de
    volgorde waarin de nodes in het bestand staan.
12. **Een ouder formaat is niet armer.** Ongedaan maken en tabbladen bewaren het document als `.ifcx`, ook als het uit een ouder formaat komt.
    Wat daarin stond en de app niet kent, bewaar je dus in het document, als `openaec::<app>::other` op het ding waar het bij hoort, en
    schrijf je in dat formaat weer terug.

Een heel klein bestand ziet er zo uit. `timestamp` blijft leeg: een datum van nu zou elke keer andere tekst geven.

```json
{
  "header": { "id": "6f1c…", "ifcxVersion": "ifcx_alpha", "dataVersion": "1.0.0", "author": "", "timestamp": "" },
  "imports": [{ "uri": "https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v2026.52.1/openaec.ifcx" }],
  "schemas": {
    "openaec::stair::step": { "value": { "dataType": "Object", "objectRestrictions": { "values": { "rise": { "dataType": "Real" } } } } }
  },
  "data": [
    { "path": "6f1c…", "children": { "a02b…": "a02b…" }, "attributes": { "openaec::project::metadata": { "name": "Trap" } } },
    { "path": "a02b…", "attributes": { "openaec::stair::step": { "rise": 0.18 } } }
  ]
}
```

## Al besloten

| Vraag | Antwoord |
|---|---|
| Welk formaat krijgt een nieuw project? | `.ifcx` |
| En een bestand in een ouder formaat van de app? | Dat opent en houdt bij *Opslaan* zijn formaat. *Opslaan als* zet `.ifcx` vooraan |
| Een geopende `.ifc`, `.docx`, `.pdf` of `.dwg`? | Blijft dat bestand |
| Mogen import en export blijven? | Ja, allemaal |
| Instellingen van de app? | Horen niet in het bestand en blijven waar ze zijn |
| Past een nieuwe wijziging niet bij een ouder schema in het bestand? | Het bestand houdt zijn release. Een begrip dat die release niet heeft, gaat met zijn definitie in `schemas` |
| Mag onze app iets toevoegen aan een node van een ander? | Ja, als de gebruiker dat doet. Wat er stond, blijft |
| Een gedeeld begrip vraagt een veld dat onze app niet heeft, zoals `formula` bij een hoeveelheid? | Laat tekst leeg (`""`). Is een getal onbekend, gebruik dan een eigen begrip |
| Heeft de app een tabblad per document? | Dat blijft: `tabs: true` |
| Hoe heten opdrachten? | `groep.naam` in het Engels. De vaste staan al in de lijst |
| Wat gebeurt er met oude MCP-tools van de app? | Weg, zodra elke tool een opdracht is. Geen dubbele namen |
| Wordt een schuifregelaar of tekstveld een opdracht? | Ja, één opdracht met de nieuwe waarde en `"typing": true` |
| Selecteren, zoomen, een tabblad kiezen? | Opdrachten met `needsApp` |
| Een venster of menu openen en sluiten? | Geen opdracht nodig; zet het in `buttons.txt` met de reden |
| Vraagt een opdracht iets, zoals *weet je het zeker*? | Een persoon ziet het venster. Een AI krijgt een fout die zegt wat hij mee moet geven |
| Mag een AI opslaan? | Ja, in de mappen die de gebruiker koos |
| Wat is `document.preview`? | Een plaatje, of HTML of SVG als tekst |
| Heet de CLI anders dan `<app>-cli`? | Nee |
| De versie in de browser? | Blijft werken. Opslaan is een download, met alles wat in het geopende bestand stond |
| Extra opmaak, een nieuw ontwerp of nieuwe functies? | Niet in deze pull request |

## Dit gaat vaak mis

- **`window` bij het laden.** Eén `window.addEventListener` of `localStorage` bovenaan een bestand dat de module importeert, en het programma
  zonder venster start niet. Zet het in een functie die het scherm aanroept. Kijk niet naar `typeof document`: een test kan er een
  namaken.
- **Logica in een hook of component.** Rapporten en berekeningen zitten vaak in het scherm. Verhuis ze; kopieer ze niet.
- **`i18next` met React.** Zet de vertalingen in een bestand zonder `react-i18next`, dan kan de module ze ook gebruiken.
- **Een bestand ophalen met `fetch("/…")`.** Zonder venster is er geen server. Importeer het: `import data from "./data.json"`, of met `?url` of
  `?raw`.
- **`jsPDF`, `canvas` en `DOMParser`.** Tekst meten met een canvas werkt niet zonder venster. Een PDF maken kan met `jspdf` of `pdf-lib` met een
  ingebed lettertype. Lees XML met een pakket, niet met `DOMParser`.
- **Een tekstveld in React dat een opdracht geeft.** Het antwoord komt een moment later, dus de cursor springt naar het eind en van `1.` blijft
  `1` over. Gebruik `Field` uit `src/openaec-kit/Field.tsx`.
- **`crypto.randomUUID`.** Die is er niet op een gewoon `http`-adres. Gebruik `newId()`.
- **`window.open`.** Die doet niets in een Tauri-app. Een rapport in een eigen venster werkt dus alleen in de browser; laat de knop in de app
  het rapport opslaan of in de app tonen.
- **Een getal buiten wat mag.** Ook bij een persoon worden de parameters nagekeken. Laat `parse` van een getalveld daarom binnen de
  grenzen van de opdracht blijven: `(text) => Math.max(0, Number(text) || 0)`.
- **De eerste build duurt lang**, tot een kwartier, omdat de motor van Chrome erin gaat. Stopt je shell hem na tien minuten, start hem dan
  opnieuw: hij gaat verder waar hij was.
- **`resource path … doesn't exist`** bij een Tauri-app: een hulpprogramma dat alleen de CI maakt. Een leeg uitvoerbaar bestand op die plek is genoeg
  om te bouwen. Commit het niet. Kijk ook met `git status` of `npm ci` iets veranderde dat in git staat.
- **Te oude TypeScript-instellingen.** De gedeelde TypeScript heeft minstens `ES2022` nodig in `target` en `lib`.
- **Snap.** Een app die ook als snap uitkomt, heeft in `snapcraft.yaml` een tweede ingang `<app>-cli` nodig, en het recht `network-bind`.
- **Twee keer dezelfde lijst.** `tool.rs` leest `commands.json`; schrijf de opdrachten niet nog eens in Rust.
- **Grote bestanden vergelijken in een test.** `assert.deepEqual` op twee grote reeksen bytes gebruikt gigabytes geheugen. Vergelijk met
  `Buffer.equals`.

## Controleren

Maak in de app een document met alles wat erin kan, sla het op als `openaec/everything.ifcx` en bewaar het in de repo. Dan:

```bash
npm ci && npm run build
cargo build --manifest-path src-tauri/Cargo.toml --bin <app>-cli
python openaec/check/check_buttons.py
python openaec/check/check_tool.py src-tauri/target/debug/<app>-cli --file openaec/everything.ifcx --change '<een opdracht>={…}'
```

`check_buttons.py` kijkt naar knoppen, velden, sneltoetsen en wat een component meekrijgt om te doen. Met `--write` zet het alles zonder
opdracht in `src/module/buttons.txt`; de redenen schrijf jij. Is een grote app nog niet klaar, dan mag één regel voor een heel bestand:
`src/pages/Report.tsx # not yet: needs report.*`. `check_tool.py` draait het echte
programma: de lijst, `run`, de MCP, de API, de schakelaar van de launcher en het bestand. Geef `--change` zo vaak als nodig is om elke
soort wijziging te raken. Werk je alleen aan het ene issue, dan is er `--commands-only` of `--ifcx-only`.

Geef in een Tauri-app ook `--app src-tauri/target/debug/<app>` mee. **Probeer daarna de open app zelf**: start hem en doe met `<app>-cli send` een
wijziging, ongedaan maken, opslaan en openen. Bouw hem dan met `--features tauri/custom-protocol`, anders zoekt hij de ontwikkelserver. Is er
geen beeldscherm, gebruik op Linux dan `xvfb-run`, of `broadwayd :99` met `GDK_BACKEND=broadway BROADWAY_DISPLAY=:99`
(met `--address 127.0.0.1`; `app.screenshot` werkt daar niet). Geef de app een eigen
`HOME` en `XDG_CONFIG_HOME`, zodat hij niet aan de instellingen van de gebruiker komt.

Zet ook in de tests van de app: elke opdracht die iets wijzigt, uitvoeren, opslaan, openen en vergelijken; en een bestand van elk ouder
formaat openen.

Laat de controles meedraaien in de CI van de app. `tauri build` maakt `<app>-cli` al mee, dus een tweede build is niet nodig:

```yaml
- run: python3 openaec/check/check_buttons.py
- run: python3 openaec/check/check_tool.py src-tauri/target/release/<app>-cli --file openaec/everything.ifcx --change '<een opdracht>={…}' --app src-tauri/target/release/<app>
```

**Starten de controles op GitHub niet?** Dat kan bij een besloten repo: het tegoed is dan op. Draai alles zelf en zet de uitkomst in de
pull request.

## De pull request

- Titel in gewone taal, met het nummer van het issue in de tekst: `Closes #…` of `Part of #…`.
- Wat een gebruiker ervan merkt, in een paar zinnen.
- De laatste regels van `check_buttons.py` en `check_tool.py`, en van de tests van de app.
- Wat je koos waar dit document niets over zegt.
- Wat je niet hebt geprobeerd, zoals Windows, macOS of het installatieprogramma.
- Zet hem op klaar, niet op concept. Merge hem niet zelf.
