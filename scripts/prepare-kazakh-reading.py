"""Fetch revision-pinned, openly licensed Kazakh poems; preserve complete source blocks.

No generated literary text. curl uses Windows certificate trust without disabling TLS.
Each EPUB is a faithful format conversion, not a facsimile of a printed edition.
"""
import datetime, hashlib, html, json, pathlib, re, subprocess, time, urllib.parse, zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local/import-cache/kazakh-wikisource'
FILES = ROOT / 'data/sources/files/kazakh-wikisource'
SNAPS = ROOT / 'data/sources/snapshots/kazakh-reading'
for folder in (CACHE, FILES, SNAPS):
    folder.mkdir(parents=True, exist_ok=True)
LICENSE = 'https://creativecommons.org/licenses/by-sa/4.0/'
LAW = 'https://www.wipo.int/wipolex/en/legislation/details/22603'
TERMS = 'https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use'

def digest(data):
    return hashlib.sha256(data).hexdigest()

def api(params):
    params = {**params, 'format': 'json', 'formatversion': '2', 'maxlag': '5'}
    url = 'https://wikisource.org/w/api.php?' + urllib.parse.urlencode(params)
    target = CACHE / (digest(url.encode()) + '.json')
    if not target.exists():
        temporary = target.with_suffix('.partial')
        subprocess.run(['curl.exe', '--fail', '--silent', '--show-error', '--max-time', '60', '--retry', '3', '--retry-delay', '15', '--retry-max-time', '180',
                        '--user-agent', 'KITAPHANA-Library/1.0 (licensed revision-pinned text import)',
                        url, '-o', str(temporary)], check=True)
        data = json.loads(temporary.read_text(encoding='utf8'))
        if 'error' in data:
            raise ValueError(data['error'])
        temporary.replace(target)
        time.sleep(6)
    return json.loads(target.read_text(encoding='utf8')), target.relative_to(ROOT).as_posix()

category, _ = api({'action': 'query', 'list': 'categorymembers',
    'cmtitle': 'Category:Абай Құнанбайұлының өлеңдері', 'cmlimit': '500', 'cmnamespace': '0'})
members = {p['title']: p['pageid'] for p in category['query']['categorymembers']}
preferred = ['Ғылым таппай мақтанба', 'Жасымда ғылым бар деп ескермедім', 'Интернатта оқып жүр',
 'Әсемпаз болма әрнеге', 'Қалың елім, қазағым, қайран жұртым', 'Жаз', 'Қыс', 'Күз', 'Жазғытұры',
 'Желсіз түнде жарық ай', 'Көзімнің қарасы', 'Айттым сәлем, Қаламқас', 'Сегіз аяқ',
 'Қансонарда бүркітші шығады аңға', 'Мен жазбаймын өлеңді ермек үшін', 'Білімдіден шыққан сөз',
 'Әуелде бір суық мұз – ақыл зерек', 'Жүректе қайрат болмаса', 'Сенбе жұртқа, тұрса да қанша мақтап',
 'Сабырсыз, арсыз, еріншек', 'Ата-анаға көз қуаныш', 'Сағаттың шықылдағы емес ермек',
 'Ғашықтың тілі тілсіз тіл', 'Құлақтан кіріп, бойды алар', 'Болыс болдым мінеки',
 'Ойға түстім, толғандым', 'Қараша, желтоқсан мен сол бір-екі ай',
 'Қартайдық, қайғы ойладық, ұйқы сергек', 'Адамның кейбір кездері',
 'Малға достың мұңы жоқ малдан басқа', 'Қуанбаңдар жастыққа', 'Жүрегім менің қырық жамау',
 'Пайда ойлама, ар ойла', 'Бай сейілді', 'Тоты құс түсті көбелек']
records, skipped = [], []
def genre(slug, kk, ru, en):
    return {'slug': slug, 'name': kk, 'nameRu': ru, 'nameEn': en}
genres = [genre('kazakh-literature', 'Қазақ әдебиеті', 'Казахская литература', 'Kazakh literature'),
          genre('kazakh-classics', 'Қазақ классикасы', 'Казахская классика', 'Kazakh classics'),
          genre('poetry', 'Поэзия', 'Поэзия', 'Poetry')]

def add(title, author, death):
    if title == 'Пайда ойлама, ар ойла':
        raise ValueError('This source is an extract of Интернатта оқып жүр; not counted as an independent complete work')
    response, cache = api({'action': 'parse', 'page': title, 'prop': 'wikitext|revid|categories'})
    page = response['parse']
    raw = page['wikitext']
    blocks = re.findall(r'<poem\b[^>]*>(.*?)</poem\s*>', raw, re.I | re.S)
    if not blocks or len(blocks) != len(re.findall(r'<poem\b', raw, re.I)):
        raise ValueError('No complete source poem blocks')
    outside = re.sub(r'<poem\b[^>]*>.*?</poem\s*>', '', raw, flags=re.I | re.S)
    outside = re.sub(r'<!--.*?-->', '', outside, flags=re.S)
    outside = re.sub(r'\[\[(?:Category|Санат):[^\]]+\]\]', '', outside, flags=re.I)
    outside = outside.replace(author, '').replace("'", '')
    outside = re.sub(r'==\s*Ескертпелер\s*==|<references\s*/>', '', outside)
    if outside.strip():
        raise ValueError('Unreviewed text outside poem: possible continuation, commentary or vandalism')
    # Plain source only: never silently omit wiki links, templates, footnotes or markup.
    text = '\n\n'.join(block.strip('\r\n') for block in blocks).replace('\r\n', '\n')
    if any(token in text for token in ['[[', '{{', '<', '>', "'''", "''"]):
        raise ValueError('Source requires separately reviewed markup conversion')
    if re.search(r'[\U0001F000-\U0001FAFF\u2600-\u27BF]|https?://|[A-Za-z]{3,}|\d', text):
        raise ValueError('Unexpected emoji, URL, Latin word or digit requires individual source review')
    if len(text) < 100 or not re.search('[ӘҒҚҢӨҰҮҺІәғқңөұүһі]', text):
        raise ValueError('Not a complete Kazakh textual work')
    if author == 'Абай Құнанбайұлы' and page['title'] not in members:
        raise ValueError('Author category membership not established')
    identity = f"ws-{page['pageid']}-{page['revid']}-v1"
    revision = f"https://wikisource.org/w/index.php?oldid={page['revid']}"
    history = 'https://wikisource.org/w/index.php?' + urllib.parse.urlencode({'title': page['title'], 'action': 'history'})
    title, author_xml = page['title'], html.escape(author)
    source_bytes = text.encode('utf8')
    txt = FILES / f'{identity}.txt'
    if txt.exists() and txt.read_bytes() != source_bytes:
        raise ValueError('Immutable source collision')
    txt.write_bytes(source_bytes)
    stanzas = ['<p class="stanza">' + '<br/>'.join(html.escape(line) for line in stanza.split('\n')) + '</p>'
               for stanza in re.split(r'\n[ \t]*\n', text)]
    body = f'<h1>{html.escape(title)}</h1><p class="author">{author_xml}</p><section id="work-source" class="poem">' + ''.join(stanzas) + '</section>'
    attribution = f'''<h1>Дереккөз және құқықтар</h1><p>{author_xml}. {html.escape(title)}.</p>
<p>Толық дербес өлең. Wikisource contributors. <a href="{html.escape(revision, quote=True)}">Тұрақты нұсқа {page['revid']}</a>.
<a href="{html.escape(history, quote=True)}">Үлес қосушылардың тарихы</a>.</p>
<p><a href="{LICENSE}">CC BY-SA 4.0</a>. <a href="{TERMS}">Wikimedia Terms of Use</a>.</p>
<p>EPUB: KITAPHANA. Пішім түрлендірілді; мәтін қысқартылған немесе аударылған жоқ. Бастапқы жолдар мен шумақтар сақталды.
Бұл баспа басылымының факсимилесі емес. Өлеңнің экрандық беттелуі түпнұсқа баспа беттері ретінде берілмейді.</p>
<p>Негізгі шығарманың авторы {death} жылы қайтыс болған. Қазақстан: автор өмірі және 70 жыл мерзімі өткен; қазіргі редакторлық түсініктемелер көшірілмеді.</p>'''
    css = 'body{font-family:Georgia,"Times New Roman",serif;line-height:1.65}h1{text-align:center;font-size:1.6em;line-height:1.3}.author{text-align:center}.stanza{text-indent:0;margin:0 0 1em;break-inside:avoid}a{overflow-wrap:anywhere}'
    def xhtml(content, poem=False):
        return '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="kk" xml:lang="kk"><head><title>' + html.escape(title) + '</title><link rel="stylesheet" type="text/css" href="book.css"/></head><body' + (' class="reading-poem"' if poem else '') + '>' + content + '</body></html>'
    files = {
      'mimetype': 'application/epub+zip',
      'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      'EPUB/work.xhtml': xhtml(body, True), 'EPUB/license.xhtml': xhtml(attribution), 'EPUB/book.css': css,
      'EPUB/nav.xhtml': xhtml('<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Мазмұны</h1><ol><li><a href="work.xhtml">' + html.escape(title) + '</a></li><li><a href="license.xhtml">Дереккөз және құқықтар</a></li></ol></nav>'),
      'EPUB/package.opf': f'''<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:kitaphana:wikisource:{identity}</dc:identifier><dc:title>{html.escape(title)}</dc:title><dc:creator>{author_xml}</dc:creator><dc:language>kk</dc:language><dc:rights>CC BY-SA 4.0; underlying work public domain in Kazakhstan. Attribution and modification notice in license.xhtml.</dc:rights><meta property="dcterms:modified">2026-11-15T00:00:00Z</meta></metadata><manifest><item id="work" href="work.xhtml" media-type="application/xhtml+xml"/><item id="license" href="license.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="style" href="book.css" media-type="text/css"/></manifest><spine><itemref idref="work"/><itemref idref="license"/></spine></package>'''}
    epub = FILES / f'{identity}.epub'
    import io
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w') as archive:
        for name, value in files.items():
            info = zipfile.ZipInfo(name, date_time=(2026, 11, 15, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED if name == 'mimetype' else zipfile.ZIP_DEFLATED
            archive.writestr(info, value.encode('utf8'))
    data = buffer.getvalue()
    if epub.exists() and epub.read_bytes() != data:
        raise ValueError('Immutable EPUB collision')
    epub.write_bytes(data)
    lines = [line for line in text.splitlines() if line.strip()]
    record = {'externalId': f"ws-{page['pageid']}", 'canonicalKey': f"edition:wikisource:{page['pageid']}",
      'sourceUrl': revision, 'title': title, 'authors': [{'name': author, 'deathYear': death}],
      'languageCode': 'kk', 'publicationYear': None,
      'description': 'Дербес өлеңнің толық қазақша мәтіні. Wikisource нұсқасынан жолдары мен шумақтары сақталып EPUB пішіміне түрлендірілді.',
      'subjects': ['Қазақ әдебиеті', 'Поэзия'], 'genres': genres,
      'rights': {'status': 'AUTHORIZED', 'license': 'CC BY-SA 4.0 for Wikisource transcription; underlying original work public domain in Kazakhstan (life + 70).',
        'licenseUrl': LICENSE, 'jurisdiction': 'Kazakhstan; CC BY-SA reuse; no worldwide public-domain assertion',
        'evidenceUrl': revision, 'checkedAt': '2026-11-15T00:00:00Z',
        'notes': f'Author died {death}; ordinary life+70 term expired. Legal reference: {LAW}. Source revision {page["revid"]}. Author attribution and Wikisource contributors/history {history}. License {LICENSE}; terms {TERMS}. Faithful format adaptation with notice, no abridgment/translation/new literary text. No modern commentary or images copied. Complete independent poem, not an entire novel or collection.'},
      'files': [{'format': 'EPUB', 'url': revision, 'sha256': digest(data), 'mimeType': 'application/epub+zip', 'contentFile': f'kazakh-wikisource/{identity}.epub'}],
      'rawMetadata': {'sourceRevisionId': page['revid'], 'sourcePageId': page['pageid'], 'workType': 'poem',
        'sourceApiFile': cache, 'sourceTextFile': txt.relative_to(ROOT).as_posix(), 'sourceTextSha256': digest(source_bytes),
        'sourceFirstLine': lines[0], 'sourceLastLine': lines[-1], 'sourceLineCount': len(lines), 'sourcePoemBlocks': len(blocks), 'sourceStanzaCount': len(stanzas),
        'originalFormat': 'MediaWiki poem/plain text', 'derivedFormat': 'EPUB', 'contributorHistoryUrl': history,
        'licenseUrl': LICENSE, 'adaptation': 'Format conversion only; original complete text, line/stanza boundaries preserved.'}}
    records.append(record)
    print(json.dumps({'prepared': len(records), 'pageId': page['pageid'], 'revision': page['revid'], 'lines': len(lines)}, ensure_ascii=True), flush=True)

add('Кел, балалар, оқылық', 'Ыбырай Алтынсарин', 1889)
for candidate in preferred:
    if len(records) >= 30:
        break
    if candidate not in members:
        skipped.append({'title': candidate, 'reason': 'Exact title not present in author category'})
        continue
    try:
        add(candidate, 'Абай Құнанбайұлы', 1904)
    except ValueError as error:
        skipped.append({'title': candidate, 'reason': str(error)})
manifest = {'version': 1, 'provider': 'KAZAKH_VERIFIED', 'generatedAt': '2026-11-15T00:00:00Z',
 'metadataLicense': 'Factual metadata and attribution; source text CC BY-SA 4.0; underlying original works public domain in Kazakhstan.', 'records': records}
encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf8')
output = SNAPS / (digest(encoded) + '.json')
output.write_bytes(encoded)
report = {'manifest': output.relative_to(ROOT).as_posix(), 'preparedWorks': len(records), 'workType': 'complete independent poems', 'skipped': skipped, 'textSource': 'Wikisource revision-pinned MediaWiki API', 'license': LICENSE}
(ROOT / 'docs/KAZAKH_ACQUISITION.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(report, ensure_ascii=True), flush=True)
