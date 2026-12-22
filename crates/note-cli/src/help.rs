pub fn text(command:Option<&str>)->&'static str{
    match command.unwrap_or(""){
        "note"=>NOTE,"pages"=>PAGES,"folder"=>FOLDER,"tag"=>TAG,"smart-folder"=>SMART,"attachment"=>ATTACHMENT,
        "trash"=>TRASH,"template"=>TEMPLATE,"settings"=>SETTINGS,"canvas"=>CANVAS,"workspace"=>WORKSPACE,
        "link"=>LINK,"backup"=>BACKUP,"gui"=>GUI,"rpc"|"rpc-stdio"=>RPC,
        "status"=>"USAGE: note-cli status\nShows the active database, Schema v7, WAL, and entity counts.\n",
        "doctor"=>"USAGE: note-cli doctor [--prune-links]\nChecks integrity, WAL, attachments, and links.\n",
        "search"=>"USAGE: note-cli search <query> [--scope all|notes|attachments|workspace|mindmap|drawio|topology] [--folder UUID] [--limit N]\n",
        "database"=>"USAGE: note-cli database import <path>\nCopies an existing database into the selected store.\n",
        "topology"=>"USAGE: note-cli topology list|get|create|update|duplicate|delete [ID] [--title TEXT] [--folder UUID|root] [--map-kind topology|mindmap] [--parent UUID|root] [--mindmap-file JSON] [--file JSON]\n       note topology reorder UUID [UUID ...]\n       note topology dsl parse|serialize <path|-> [--out PATH]\n       note topology mind catalog|layout|svg|livecode-parse|livecode-serialize|xmind-import|xmind-export [path|-] [--format markdown|mermaid] [--dark] [--out PATH]\n",
        _=>ROOT,
    }
}

const ROOT:&str=r#"note-cli — Note CLI (Schema v7 WAL)

USAGE:
  note-cli [global-options] <command> [subcommand] [options]

GLOBAL OPTIONS:
  --db <path>             Database override (NOTE_DB_PATH)
  --attachments <dir>     Attachment root override (NOTE_ATTACHMENTS_DIR)
  --json                 JSON envelope {ok,data,error}
  --format <format>      text|json|dsl|md|svg|xml|tsv|csv|html
  --quiet, -q            Suppress non-error text; JSON is retained
  --help, -h             Help for root or any command
  --version, -V          Print version

COMMANDS:
  status, doctor         Database status and diagnostics
  note, pages            Notes and the mixed page tree
  folder, tag            Organization
  smart-folder           Saved rule filters
  attachment             Managed attachment files and source links
  trash, template        Deleted pages and note templates
  settings, search       Preferences and multi-entity search
  canvas                 MindMap, Pad, original NoteCanvasDSL, and XML
  workspace              Pages and database views, rows, and subtasks
  link                   Cross-entity links and graph layouts
  backup, database       Backup bundles and database import
  topology               Maps and topology DSL
  gui                    Explicitly configured cross app
  rpc, rpc-stdio         Same-store JSON command transport

Exit status: 0 success, 1 runtime error, 2 usage error, 3 not found.
"#;

const NOTE:&str=r#"USAGE: note-cli note <action> [options]
  list [--folder UUID] [--deleted] [--pinned] [--quick-note] [--tag NAME]
  get UUID [--format text|md|json] [--password PASSWORD] [--meta-only]
  create [--title TEXT] [--body MARKDOWN] [--file PATH|-] [--folder UUID] [--pin] [--quick-note] [--tag NAME ...]
  update UUID [--title TEXT] [--body MARKDOWN] [--file PATH|-] [--append MARKDOWN]
  update UUID --document PATH|- | --append-sketch PATH|-
  delete UUID [--purge|--permanent]
  restore UUID [--folder UUID]
  purge [--id UUID | --older-than-days N]
  move UUID --folder UUID
  pin UUID [--on|--off]
  tag UUID [--add NAME ...] [--remove NAME ...]
  lock UUID --password PASSWORD
  unlock UUID --password PASSWORD [--remove]
  close UUID
  versions UUID [--snapshot REASON]
  restore-version VERSION_UUID
  duplicate UUID
  export UUID [--format md|text|html|json] [--out PATH]
  export-all --out DIRECTORY
  import PATH [--folder UUID]
"#;
const PAGES:&str=r#"USAGE: note-cli pages <action> [options]
  tree [--folder UUID] [--trash]
  create notes|notion [--title TEXT] [--body MARKDOWN] [--studio html|markdown|svg|latex|slides|data] [--code TEXT|--code-file PATH|-] [--folder UUID|--parent KIND:UUID]
  update KIND:UUID [--title TEXT] [--body MARKDOWN] [--file PATH|-] [--append MARKDOWN] [--studio html|markdown|svg|latex|slides|data] [--code TEXT|--code-file PATH|-] [--property KEY=VALUE ...] [--remove-property KEY ...]
  duplicate KIND:UUID
  move KIND:UUID (--folder UUID|--parent KIND:UUID|--before KIND:UUID|--after KIND:UUID)
  trash KIND:UUID
  restore KIND:UUID
Page references: notes:<UUID> or notion:<UUID>.
"#;
const FOLDER:&str=r#"USAGE: note-cli folder <action> [options]
  list
  create NAME [--parent UUID] [--icon SYMBOL] [--color HEX]
  rename UUID NAME
  move UUID [--parent UUID|root]
  delete UUID
  sort UUID [manual|dateEdited|dateCreated|title|inherit]
"#;
const TAG:&str=r#"USAGE: note-cli tag list [--query TEXT]
       note-cli tag notes NAME [NAME ...]
       note-cli tag rename OLD NEW
       note-cli tag delete NAME
"#;
const SMART:&str=r#"USAGE: note-cli smart-folder list|notes|create|update|delete [UUID] [options]
  create --name TEXT [--mode all|any] [--icon SYMBOL] --rule KIND=VALUE ...
  update UUID [--name TEXT] [--mode all|any] [--icon SYMBOL] [--rule KIND=VALUE ...]
Rules: tag,text,created-days,edited-days,checklist,attachment,folder,pinned,locked,quick-note,links.
"#;
const ATTACHMENT:&str=r#"USAGE: note-cli attachment <action> [options]
  list [--kind image|pdf|audio|sketch|file] [--note UUID] [--query TEXT]
  preview UUID [--out PATH]
  source UUID [--anchor]
  add NOTE_UUID FILE [--kind KIND] [--native-audio] [--transcript TEXT]
  reindex UUID | --missing [--note UUID]
  delete UUID
"#;
const TRASH:&str="USAGE: note-cli trash list [--kind notes|notion]\n       note trash restore|delete KIND:UUID\n       note trash empty\n";
const TEMPLATE:&str=r#"USAGE: note-cli template <action> [options]
  list [--kind built-in|custom] [--query TEXT]
  preview UUID
  use UUID [--folder UUID]
  save NOTE_UUID --name TEXT [--icon SYMBOL] [--description TEXT]
  delete UUID
"#;
const SETTINGS:&str=r#"USAGE: note-cli settings get
       note-cli settings set KEY VALUE
Keys: appearance,accentColorHex,defaultSort,sortDirection,groupByDate,newNoteStartsWith,
defaultFontSize,zoomScale,sortCheckedItemsToBottom,enableMarkdownShortcuts,
enableMathNotes,showWordCountBar,useBiometricsForLockedNotes,autoLockMinutes,taskCompletionGraceDelay.
appearance: system|light|dark|eyecare-green|eyecare-warm|eyecare-mist|eyecare-night|feishu.
"#;
const CANVAS:&str=r#"USAGE: note-cli canvas <action> [options]
  list [--kind all|mindmap|diagram]
  get UUID [--format dsl|code|json|xml|svg]
  create [--kind diagram|mindmap] [--pad-kind drawio|code] [--diagram-type TYPE] [--code TEXT|--code-file PATH|-] [--parent UUID] [--title TEXT] [--dsl PATH|-] [--template NAME] [--var KEY=VALUE ...]
  update UUID [--title TEXT] [--diagram-type TYPE] [--code TEXT|--code-file PATH|-] [--parent UUID|root] [--dsl PATH|-] [--xml PATH|-] [--structure LAYOUT] [--pin|--favorite]
  reorder UUID [UUID ...]
  duplicate UUID
  delete UUID
  convert ID|PATH|- --to mindmap|diagram [--save] [--title TEXT] [--out PATH]
  export UUID [--format dsl|drawio|json|svg|md] [--out PATH]
  import PATH|- [--id UUID] [--kind mindmap|diagram] [--title TEXT] [--folder UUID]
  bindings CANVAS_UUID
  backlinks NOTE_UUID
  bind CANVAS_UUID NOTE_UUID (--topic UUID|--page ID --cell ID)
  unbind CANVAS_UUID (--topic UUID|--page ID --cell ID)
  create-linked-note CANVAS_UUID (--topic UUID|--page ID --cell ID) [--title TEXT] [--body MARKDOWN]
  compile-to-note MINDMAP_UUID
  render ID|PATH|- [--dark] [--out PATH]
  diff LEFT_ID_OR_PATH RIGHT_ID_OR_PATH
  validate PATH|-
  template [list|NAME [--var KEY=VALUE ...] [--create] [--title TEXT]]
  dsl parse|validate PATH|-
  dsl format PATH|- [--out PATH]
  dsl compile ID|PATH|- [--to drawio|xml|mindmap|json|svg|dsl] [--out PATH]
  dsl diff LEFT RIGHT
  dsl svg ID|PATH|- [--dark] [--out PATH]
  dsl templates
  dsl template NAME [--var KEY=VALUE ...] [--create] [--title TEXT]
"#;
const WORKSPACE:&str=r#"USAGE: note-cli workspace <action> [options]
  pages [--tree] [--deleted]
  page-get UUID [--format text|md|json]
  page-create --title TEXT [--body MARKDOWN] [--file PATH|-] [--studio html|markdown|svg|latex|slides|data] [--code TEXT|--code-file PATH|-] [--parent UUID] [--favorite]
  page-update UUID [--title TEXT] [--body MARKDOWN] [--append MARKDOWN] [--studio KIND] [--code TEXT|--code-file PATH|-] [--favorite BOOL]
    [--full-width BOOL] [--small-text BOOL] [--font default|serif|mono] [--cover PRESET|none]
    [--icon SYMBOL] [--description TEXT] [--property KEY=VALUE ...] [--remove-property KEY ...]
  page-delete UUID [--permanent]
  page-duplicate UUID
  page-to-note UUID
  page-from-note UUID [--parent UUID] [--password PASSWORD]
  page-to-mindmap UUID
  page-embed-db UUID [--title TEXT]
  templates
  template-apply ID [--title TEXT] [--parent UUID|--page UUID]
  db-list
  db-create --title TEXT [--view list|board|table|calendar|gallery] [--columns A,B,C]
  db-update UUID [--title TEXT] [--view TYPE] [--property NAME:TYPE=CHOICES ...]
  db-delete UUID
  db-views UUID
  db-view UUID [--view NAME|TYPE|UUID] [--file PATH|-]
  db-view-items UUID [--view NAME|TYPE|UUID]
  db-items UUID
  db-item-add DB_UUID --title TEXT [--column ID|NAME] [--notes TEXT] [--priority none|low|medium|high] [--due-date DATE]
  db-item-update UUID [--title TEXT] [--notes TEXT] [--completed BOOL] [--priority VALUE]
    [--property NAME-OR-ID=VALUE ...] [--due-date DATE|none] [--flagged BOOL] [--linked-note UUID|none]
  db-item-move UUID --column ID|NAME
  db-item-delete UUID
  db-subtask add ITEM_UUID --title TEXT
  db-subtask check ITEM_UUID SUBTASK_UUID [--completed BOOL]
  db-subtask rename ITEM_UUID SUBTASK_UUID --title TEXT
  db-subtask remove ITEM_UUID SUBTASK_UUID
  export DB_UUID [--format csv|markdown] [--out PATH]
  formula EXPRESSION [--database UUID] [--item UUID]
"#;
const LINK:&str=r#"USAGE: note-cli link <action> [options]
  list [--kind KIND --id UUID [--sub ANCHOR]|--entity note://...]
  add --from KIND:UUID --to KIND:UUID [--relation TYPE]
  remove [--id] LINK_UUID|SOURCE_UUID->TARGET_UUID
  remove --from ENDPOINT --to ENDPOINT
  graph [--layout force|radial|hierarchy] [--focus UUID --depth 1|2|3]
    [--folder UUID] [--search TEXT] [--shared-tags] [--no-cross-links]
    [--kind KIND --id UUID --sub ANCHOR|--entity note://...]
"#;
const BACKUP:&str="USAGE: note-cli backup create|restore|inspect PATH\n";
const GUI:&str=r#"USAGE: note-cli gui open [note:UUID|drawio:UUID|new|quick-note|note://...]
       note-cli gui focus
       note-cli gui reload [--entity NAME]
Uses the installed app. Set NOTE_GUI to open a standalone build.
"#;
const RPC:&str=r#"USAGE: note-cli [--db PATH] rpc --operation OP [--payload JSON|--file PATH|-]
       note-cli [--db PATH] rpc-stdio

rpc-stdio reads one JSON object per line: {"id":optional,"operation":"OP","payload":{...}}
Responses are one-line {ok,data,error} objects, with the optional id echoed.
The same store and session remain active until EOF. No progress logs go to stdout.
"#;
