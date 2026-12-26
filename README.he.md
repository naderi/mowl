<div align="center">

<img src="docs/logo.png" alt="Mowl">

[English](README.md) · [Deutsch](README.de.md) · [فارسی](README.fa.md) · [العربية](README.ar.md) · **עברית**

</div>

> ℹ️ תרגום זה נוצר אוטומטית. הגרסה הקובעת היא ה־[README באנגלית](README.md).

# Mowl

**עורך Markdown מינימליסטי, נייד ו־WYSIWYG.**

מקלידים Markdown ורואים אותו מעוצב מיד — בסגנון Typora. חזק מספיק לכתיבה אמיתית
(טבלאות, נוסחאות, קוד, הערות שוליים, כיווניות מימין לשמאל), ועדיין קובץ הרצה יחיד
של כ־7 מ״ב שנפתח מיד ולא עומד לך בדרך.

***

## למה Mowl

- **חזק יותר משנדמה.** עריכה חיה (WYSIWYG), מסמכים בלשוניות, תפריט בלוק, טבלאות
  GFM עם גרירה לסידור מחדש, נוסחאות KaTeX, קוד עם צביעת תחביר, חיפוש והחלפה,
  תמיכה בכתיבה מימין לשמאל, וייצוא HTML/PDF עצמאי.
- **רזה במיוחד.** בלי Electron. Mowl בנוי על [Tauri](https://tauri.app) ועל
  ה־WebView של מערכת ההפעלה שלך, כך שכל היישום הוא **קובץ הרצה נייד יחיד של כ־7
  מ״ב** — בלי מתקין, בלי מה לחלץ, בלי שירותי רקע.
- **מהיר באמת.** הליבה היא Rust, החלון מקורי, והפעלה קרה מיידית למעשה. זה מרגיש
  כמו עורך טקסט, לא כמו יישום ווב.
- **נייד מיסודו.** קובץ `settings.toml` יחיד הניתן לעריכה ידנית יושב ליד קובץ
  ההרצה. העבר את `Mowl.exe` לזיכרון נייד וההעדפות שלך נוסעות איתו.

## תכונות

### ✍️ עריכה חיה WYSIWYG

מונע על ידי [Milkdown Crepe](https://milkdown.dev) (ProseMirror). כותרות, מודגש,
רשימות, ציטוטים והשאר מתעצבים תוך כדי הקלדה — אך המסמך בכונן תמיד נשאר Markdown
פשוט ונייד.

### 🔗 קישורים בלי להתעסק בתחביר

בחר טקסט, ואז **הדבק כתובת עם `Ctrl/Cmd+V`** — הבחירה הופכת לטקסט הקישור והכתובת
שהודבקה הופכת ליעד שלו. בלי להקליד `[]()`, בלי חלון. מעדיף מקלדת? בחר טקסט ולחץ
**`Ctrl/Cmd+K`** כדי להפוך אותו לקישור עם הכתובת שבלוח (או קישור ריק למילוי).

### 🖼️ תמונות שפשוט מופיעות

`![alt](picture.png)` מוצג ישירות בעורך, כולל **נתיבים יחסיים** שמתפענחים ביחס
לתיקייה של המסמך עצמו (`./assets/diagram.png`, `../shared/logo.svg`) ונתיבים
מקומיים מוחלטים — לא רק כתובות `http(s)`. הוסף אחת מתפריט הבלוק `⠿` («Image»), ואז
הדבק קישור או בחר קובץ.

### ↔️ תמיכה בכתיבה מימין לשמאל

כיוון הכתיבה הוא **לכל קובץ בנפרד**: לחיצה אחת מחליפה את המסמך הפעיל בין
**משמאל‑לימין ומימין‑לשמאל** — לכתיבה בפרסית, ערבית או עברית. בעת הפתיחה הכיוון
מזוהה מהתוכן (התו הכיווני הראשון). בלוקי קוד תמיד נשארים משמאל לימין — גם בתוך
מסמך מימין לשמאל — והכיוון עובר גם לייצוא ה־HTML (`<html dir="rtl">`).

### 🧱 תפריט בלוק

רחף מעל בלוק כלשהו ולחץ על הכפתור `⠿` לתפריט מהיר שפועל על אותו בלוק:

- **הפוך ל־** — טקסט, כותרת 1–3, רשימת תבליטים, רשימה ממוספרת, ציטוט, בלוק קוד או
  **טבלה**
- **הוסף** טבלה, תמונה, קו מפריד או שורה ריקה מעל/מתחת
- **שכפל** או **מחק** את הבלוק

סוג הבלוק הנוכחי מודגש כך שתמיד תדע מה אתה עורך. לסוגי «הפוך ל־» יש גם קיצורי
מקלדת — `Ctrl/Cmd+0`–`7` (טקסט, כותרת 1–3, רשימת תבליטים, רשימה ממוספרת, ציטוט,
בלוק קוד) — המוחלים על הבחירה בדיוק כמו בתפריט.

### 😀 אימוג'י

`Ctrl/Cmd+.` פותח בורר אימוג'י עם חיפוש, או פשוט הקלד `:shortcode:` (למשל
`:tada:` ← 🎉 ו־`:+1:` ← 👍) והוא הופך לאימוג'י עם הנקודתיים הסוגרות. יוניקוד
מקורי — בלי תמונות, שום דבר לא יורד.

### 📑 לשוניות עם שחזור הפעלה

פתח כמה מסמכים בלשוניות. סגור את Mowl, פתח שוב, והלשוניות שלך — ואפילו מיקומי
הגלילה שלהן — חוזרות. (ניתן לכיבוי בהגדרות.)

### 👁️ תצוגת מקור

החלף בין העורך העשיר ל־**Markdown הגולמי** באזור טקסט פשוט עם `Ctrl/Cmd+Shift+C`.
`Tab` / `Shift+Tab` מזיזים פנימה והחוצה את השורות המסומנות, והביטול המקורי ממשיך
לעבוד. מיקום הקריאה נשמר בעת המעבר.

### 🔍 חיפוש והחלפה

`Ctrl/Cmd+F` לחיפוש, `Ctrl/Cmd+H` להחלפה — עובד גם בעורך WYSIWYG וגם בתצוגת המקור.

### 📊 טבלאות שמתנהגות יפה

טבלאות GitHub‑Flavored Markdown מלאות. **גרור שורות ועמודות** כדי לסדר אותן מחדש,
הוסף טבלה ישירות מתפריט הבלוק, וטבלאות שהוקלדו ידנית מיושרות וממולאות אוטומטית
בקובץ ה־`.md` השמור כך ש־Markdown הגולמי נשאר קריא.

### 🧮 נוסחאות ו־💻 קוד

- נוסחאות **KaTeX**, בשורה (`$…$`) ובתצוגה (`$$…$$`)
- תרשימי **Mermaid** (תרשימי זרימה ועוד) בבלוקי קוד ```` ```mermaid ````, מצוירים ישירות מתחת לקוד
- **בלוקי קוד** עם צביעת תחביר וזיהוי שפה

בנוסף לשאר GFM: רשימות משימות, הערות שוליים, קו חוצה, קישורים אוטומטיים.

**טקסט מודגש בסימון:** `==טקסט==`, בהקלדה ישירה, מסרגל הכלים של הבחירה או עם `Ctrl+Alt+H` (ב‑macOS: `⌥⌘H`).

### 📤 ייצוא

- **HTML עצמאי** — קובץ יחיד עם סגנונות KaTeX וצביעה מוטמעים, אין מה לארח. תמונות
  מקומיות מוטמעות כ־data‑URL.
- **PDF** דרך חלון ההדפסה של המערכת

### 🎨 ערכות נושא ומראה

ערכת נושא בהירה וכהה שעוקבת אחר מערכת ההפעלה כברירת מחדל, עם מתג ידני. גופן העורך,
גודל הגופן, גופן תצוגת המקור וצבע ההדגשה — כולם ניתנים להגדרה.

בנוסף אפשר לבחור ערכות צבע בהגדרות: GitHub Light ו‑GitHub Dark מצורפות ל‑Mowl. ערכה צובעת את החלון, העורך
ואת התחביר של בלוקי הקוד. אפשר להוסיף כל ערכת צבע סטנדרטית של VS Code‏ (`.json`) על ידי הנחתה בתיקייה
`Themes` לצד `settings.toml`, ולמחוק את אלה שלא צריך.

### 🧩 HTML גולמי, מוצג

קובצי Markdown מ־GitHub מלאים בקטעי HTML קטנים. Mowl מציג את הנפוצים שבהם כמות
שהם, במקום כתגיות טקסט: `<img>` (כולל נתיבים מקומיים, `width`/`align`, ותמונות עטופות
ב־`<div align="center">`, ב־`<p>` או ב־`<a>`), `<kbd>`, `<u>`, `<mark>`, קישורים שנכתבו כ־`<a href>`,
מקטעי `<details>` / `<summary>` מתקפלים (לחיצה על הכותרת מקפלת), בלוקים של
`<div align="…">` וסימני `<!--more-->`. זו תצוגה בלבד — ה־Markdown נשמר בדיוק כפי
שכתבת, וכל השאר נשאר טקסט גולמי.

לחיצה על תמונה מציגה סרגל כלים קטן: ליישר אותה לשמאל, למרכז או לימין, לשנות את
גודלה ל־25 / 50 / 75 / 100% מהגודל המקורי, או להסיר אותה. תמונה שלא נגעו בה נשארת
Markdown רגיל (`![alt](pic.png)`); ברגע ששינית גודל או יישור היא נשמרת כ־
`<img src alt width align>`, שאותו מבינים GitHub ורוב הרנדררים האחרים — וכשמחזירים
לברירות המחדל היא חוזרת ל־Markdown רגיל.

### 🗂️ שיוך קבצים

הגדר את Mowl כיישום ברירת המחדל לקבצי `.md` / `.markdown` (דרך המתקין). לחיצה
כפולה על קובץ Markdown פותחת אותו בלשונית חדשה בחלון הפעיל.

אפשר גם לגרור קובץ אחד או יותר מסוג `.md` / `.markdown` / `.mdx` / `.txt` אל החלון
כדי לפתוח אותם.

משתמשים ב־`Mowl.exe` הנייד ב־Windows? במסך ההגדרות יש מקטע **System** עם כפתור
*Register* שמוסיף את Mowl לתפריט "Open with" של קובצי Markdown — לכל משתמש בנפרד,
בלי הרשאות מנהל, וניתן להסרה מלאה. (Windows לא מאפשר לתוכנה להפוך את עצמה לברירת
מחדל; בחר *Always* פעם אחת בחלון "Open with".) אם מזיזים את קובץ ההרצה, Mowl מתקן
את הרישום בהפעלה הבאה.

**שורת פקודה:** `Mowl.exe file.md:LINE:COL` (או `--goto LINE:COL file.md`, `-g`) פותח את הקובץ כשהסמן בשורה ובעמודה האלה של קוד המקור ב־Markdown — בעורך ובתצוגת המקור. תוכנות אחרות יכולות להעביר כך את מיקום הסמן שלהן, למשל MowlView עם `EditorArgs="%FILE%:%LINE%:%COL%"`. Mowl שכבר רץ מקבל את הקובץ (ואת המיקום).

### ⚙️ הגדרות: ממשק או קובץ

אפשר לשנות כל הגדרה מתוך האפליקציה — כפתור ההגדרות בסרגל הכלים (או `Ctrl/Cmd+,`)
מקפל פנימה את מסך ההגדרות מעל העורך, עם פקד לכל אפשרות, והשינויים מוחלים ונשמרים
תוך כדי. או ערוך את קובץ `settings.toml` היחיד והמתועד ליד קובץ ההרצה בכל עורך
טקסט — Mowl **קולט את השינוי תוך שנייה, בלי הפעלה מחדש**. אם תיקיית התוכנית
לקריאה בלבד, Mowl נסוג לתיקיית ההגדרות של מערכת ההפעלה ומודיע לך על כך בחלון.
כל גרסה מגיעה גם עם `settings.example.toml` מתועד במלואו.

### 🔄 עדכונים

ב־Windows Mowl יכול לעדכן את עצמו. **About ← Check for updates** בודק את הגרסה
האחרונה ב־GitHub; אם יש חדשה יותר אפשר להוריד אותה, ו־Mowl מאמת את החתימה שלה מול
מפתח שמובנה באפליקציה לפני שהוא מתקין משהו. `Mowl.exe` הנייד מוחלף במקומו ומופעל
מחדש (הגרסה הקודמת נשארת לידו בשם `Mowl.exe.old` עד ההפעלה הבאה), גרסאות המתקין
מריצות את המתקין החדש, והתקנות Scoop מופנות ל־`scoop update mowl`. פעם ביום, בעת
ההפעלה, Mowl בודק בשקט ומציב נקודה על כפתור About אם יש חדש. זה הרגע היחיד שבו
Mowl פונה לאינטרנט מעצמו — אפשר לכבות זאת ב־**Settings ← System ← Check for updates
automatically** או עם `auto_check_updates = false`. ב־**Settings ← System** יש גם
כפתור *Check now*.

### 🌍 שפות

הממשק זמין ב-13 שפות: English · Deutsch · Español · Français · Italiano · Português · Русский · Українська · 简体中文 · हिन्दी · العربية · فارسی · עברית. הוא עוקב אחר שפת המערכת כברירת מחדל
(`language = "system"` או קוד כמו `"de"`, ניתן להחלפה במסך ההגדרות).

> **הערה:** אנגלית וגרמנית נכתבו ידנית. שאר השפות נוצרו בידי בינה מלאכותית
> ועלולות להכיל טעויות (הספרדית היא תרומה של הקהילה). תיקונים יתקבלו בברכה.

הטקסטים אינם חלק מהתוכנה: כל שפה היא קובץ קטן בתיקיית `lang` שלצד `Mowl.exe`
(`de.json`, `es.json`, …), ש-Mowl מוריד מהגרסה האחרונה (`lang.zip`, חתום) ומשאיר
מעודכן. שינויים אישיים שלכם שייכים ל-`<code>.user.json` (למשל `lang/de.user.json`) —
עדכונים לעולם לא נוגעים בקבצים אלה. כדי להוסיף או לתקן שפה, העתיקו את
[`lang/en.json`](lang/en.json) ושלחו pull request; ראו [`lang/README.md`](lang/README.md).


## Screenshots

| בהיר                                           | כהה                                        |
| ---------------------------------------------- | ------------------------------------------ |
| ![Mowl בעריכת מסמך](docs/screenshot-light.png) | ![Mowl במצב כהה](docs/screenshot-dark.png) |

| מימין לשמאל (לכל קובץ)                       |                        תפריט הבלוק                        |
| -------------------------------------------- | :-------------------------------------------------------: |
| ![מסמך מימין לשמאל](docs/screenshot-rtl.png) | ![תפריט הבלוק על הכפתור ⠿](docs/screenshot-block-menu.png) |

## קיצורי מקלדת

| פעולה                     | קיצור              |
| ------------------------- | ------------------ |
| לשונית חדשה               | `Ctrl/Cmd+N`       |
| פתיחה                     | `Ctrl/Cmd+O`       |
| שמירה                     | `Ctrl/Cmd+S`       |
| שמירה בשם                 | `Ctrl/Cmd+Shift+S` |
| סגירת לשונית              | `Ctrl/Cmd+W`       |
| הלשונית הבאה              | `Ctrl+Tab` / `Ctrl/Cmd+PageDown` |
| הלשונית הקודמת            | `Ctrl+Shift+Tab` / `Ctrl/Cmd+PageUp` |
| מעבר ללשונית 1–8 / האחרונה | `Alt+1`–`9` |
| ייצוא (HTML / PDF)        | `Ctrl/Cmd+E`       |
| החלפת תצוגת מקור          | `Ctrl/Cmd+Shift+C` |
| חיפוש                     | `Ctrl/Cmd+F`       |
| החלפה                     | `Ctrl/Cmd+H`       |
| סימון הטקסט הנבחר | `Ctrl/Cmd+Alt+H` |
| קישור מהלוח               | `Ctrl/Cmd+K`       |
| הדבקת כתובת על טקסט מסומן | `Ctrl/Cmd+V`       |
| בלוק: טקסט / כותרת 1–3 / רשימות / ציטוט / קוד | `Ctrl/Cmd+0`–`7` |
| הוספת אימוג'י             | `Ctrl/Cmd+.`       |
| הגדרות                    | `Ctrl/Cmd+,`       |

אלה ברירות המחדל. את קיצורי היישום (הכול חוץ ממקשי הלוח, הקישור וסוג הבלוק) אפשר
לשנות במסך ההגדרות — לוחצים על שדה ומקישים את הצירוף החדש — או תחת `[shortcuts]`
ב־`settings.toml`.

## Download

הורד את הגרסה האחרונה מדף ה־[Releases](../../releases).

- **Windows (x64)** — זמין עכשיו: `Mowl.exe` נייד (\~7 מ״ב, בלי התקנה) או מתקין
  NSIS
- **macOS** (x64 + arm64) ו־**Linux** (x64 + arm64 בפורמט AppImage) — *בקרוב.*
  צינור הגרסאות הרב־פלטפורמי כבר קיים
  ([`.github/workflows/release.yml`](.github/workflows/release.yml)); הבנייות
  האלה יגיעו עם גרסה מתויגת עתידית. עד אז, בנה מהמקור על פלטפורמת היעד
  (חלק [Building](README.md#building)) — Mowl הוא יישום Tauri ורץ על שלושתן.

הבנייות **אינן חתומות** או מאושרות, כך שמערכת ההפעלה עשויה להזהיר בהפעלה הראשונה:

- **Windows** — SmartScreen: *More info → Run anyway*
- **macOS** — לחיצה ימנית על היישום → *Open*, או
  `xattr -dr com.apple.quarantine /path/to/Mowl.app`
- **Linux** — `chmod +x Mowl*.AppImage` והרצה

עם כל גרסה מתפרסמים סכומי ביקורת SHA‑256.

## הגדרה

`settings.toml` יושב ליד קובץ ההרצה (ב־macOS: ליד חבילת ה־`.app`), או בתיקיית
ההגדרות של מערכת ההפעלה כחלופה. החלק העליון מיועד לעריכה ידנית ונטען מחדש בזמן
אמת (הערות ה־`#` נשארות באנגלית, כמו בקובץ):

```toml
language = "system"         # system (follow the OS) | a language code: en, de, es, fr, …
theme = "system"            # system | light | dark (or a legacy theme file name directly)
light_theme = ""            # colour theme for light mode ("" = default, e.g. "catppuccin-latte")
dark_theme = ""             # colour theme for dark mode ("" = default, e.g. "catppuccin-mocha")
direction = "ltr"           # ltr | rtl  (default for new tabs; direction is per file)
spellcheck = true
quit_on_escape = false      # press Esc to quit
quit_on_last_tab = false    # closing the last tab quits instead of opening a blank tab
list_marker = "*"           # bullet-list marker on save: * | - | +
show_path = false           # show the full file path in the title bar, not just the name
source_highlight = true     # colour Markdown syntax in the source view
diagram_engine = "pele"     # pele (small, fast, falls back to Mermaid) | mermaid
open_last_session = true    # reopen the previous session's tabs on startup
always_show_tabbar = false  # keep the tab bar visible even with only one file open
print_page_numbers = true   # page number at the bottom of printed / PDF pages
narrow_column = false       # formatted view: limit the text to a reading column (toolbar / Ctrl+R)
narrow_width = 38           # width of the reading column in em (20-200)
editor_font = ""            # WYSIWYG font family (blank = default)
editor_font_size = 16       # headings scale from this
source_font = ""            # Markdown source font (monospace)
source_font_size = 15
accent = ""                 # accent colour, e.g. "#0969da"

# below this line: managed by the app — window geometry, open tabs, per-file direction
```

## בנייה מהמקור

דרישות מוקדמות:

- Rust (גרסת stable; שרשרת כלים MSVC ב־Windows) — <https://rustup.rs>
- Node 20+ ו־`pnpm`
- תלויות WebView של הפלטפורמה — <https://tauri.app/start/prerequisites/>

```bash
pnpm install
pnpm tauri dev                       # run with hot reload
pnpm tauri build                     # release bundles for the host OS
pnpm tauri build --bundles nsis      # Windows: installer + portable exe
pnpm exec tsc --noEmit               # frontend typecheck
cargo test --manifest-path src-tauri/Cargo.toml   # Rust unit tests
```

**חיתוך גרסה:** העלה את `version` ב־**שני** הקבצים `package.json` ו־
`src-tauri/tauri.conf.json`, ואז דחוף תג `v*` — `.github/workflows/release.yml`
בונה את Windows / macOS / Linux (x64 + arm64) ופותח טיוטת גרסה ב־GitHub עם סכומי
ביקורת.

מרחיב את Mowl? קרא את **[ARCHITECTURE.md](ARCHITECTURE.md)** — הוא ממפה כל קובץ
ומראה איך להוסיף כפתורי סרגל כלים, פריטי תפריט בלוק, הגדרות ופקודות.

## מחסנית טכנולוגית

| שכבה                  | בחירה                                                   |
| --------------------- | ------------------------------------------------------- |
| מעטפת                 | [Tauri v2](https://tauri.app) (Rust, WebView של המערכת) |
| עורך                  | [`@milkdown/crepe`](https://milkdown.dev) (ProseMirror) |
| ייצוא Markdown ← HTML | [`comrak`](https://github.com/kivikakk/comrak) (Rust)   |
| נוסחאות               | [KaTeX](https://katex.org)                              |

## תמיכה

אם Mowl חוסך לך זמן, אפשר לתמוך בפיתוח שלו ב־Ko‑fi. ☕

<a href='https://ko-fi.com/N7N123QIX0' target='_blank'><img height='36' style='border:0px;height:36px;' src='https://storage.ko-fi.com/cdn/kofi2.png?v=6' border='0' alt='Buy Me a Coffee at ko-fi.com' /></a>

---

© 2026 [Ali Naderi](https://github.com/naderi) · [digitalent.dev](https://digitalent.dev/en/)
