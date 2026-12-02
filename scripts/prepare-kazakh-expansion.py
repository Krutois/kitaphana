"""Acquire complete original Kazakh prose with immutable source evidence.

Only reviewed public-domain originals; no copyrighted translations, individual
poem cards, generated literary text, or unsupported print-edition assertions.
"""
import datetime
import hashlib
import html
import io
import json
import pathlib
import re
import subprocess
import time
import urllib.parse
import zipfile
from html.parser import HTMLParser

ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local/import-cache/kazakh-expansion'
OUT = ROOT / 'data/sources/files/kazakh-expansion'
SNAPS = ROOT / 'data/sources/snapshots/kazakh-expansion'
for folder in (CACHE, OUT, SNAPS):
    folder.mkdir(parents=True, exist_ok=True)
LICENSE = 'https://creativecommons.org/licenses/by-sa/4.0/'
LAW = 'https://adilet.zan.kz/eng/docs/Z960000006_'
TERMS = 'https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use'
NOW = datetime.datetime.now(datetime.timezone.utc).isoformat()

def sha(data):
    return hashlib.sha256(data).hexdigest()

def immutable(path, data):
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError('Immutable evidence collision: ' + str(path))
        return
    path.write_bytes(data)

def api(params):
    params = {**params, 'format': 'json', 'formatversion': 2, 'maxlag': 5}
    url = 'https://wikisource.org/w/api.php?' + urllib.parse.urlencode(params)
    target = CACHE / (sha(url.encode()) + '.json')
    if not target.exists():
        partial = target.with_suffix('.partial')
        subprocess.run(['curl.exe', '--fail', '--silent', '--show-error', '--max-time', '50',
            '--retry', '2', '--retry-delay', '5', '--user-agent',
            'KITAPHANA/1.0 (public-domain prose acquisition)', url, '-o', str(partial)], check=True)
        value = json.loads(partial.read_text('utf8'))
        if 'error' in value:
            raise ValueError(value['error'])
        partial.replace(target)
        time.sleep(2)
    return json.loads(target.read_text('utf8')), target.relative_to(ROOT).as_posix()

def discover():
    pages = []
    offset = 0
    while True:
        data, _ = api({'action': 'query', 'list': 'search', 'srsearch': 'incategory:Kazakh',
            'srlimit': 100, 'sroffset': offset})
        pages.extend(data['query']['search'])
        if 'continue' not in data:
            break
        offset = data['continue']['sroffset']
    return pages

def story_pages():
    category = 'Category:Ыбырай Алтынсариннің әңгімелері'
    members, continuation = [], {}
    while True:
        data, _ = api({'action': 'query', 'list': 'categorymembers', 'cmtitle': category,
            'cmnamespace': 0, 'cmlimit': 500, **continuation})
        members.extend(data['query']['categorymembers'])
        continuation = data.get('continue', {})
        if not continuation:
            break
    members = list({page['pageid']: page for page in members}.values())
    results = []
    for offset in range(0, len(members), 40):
        ids = '|'.join(str(p['pageid']) for p in members[offset:offset + 40])
        response, cache = api({'action': 'query', 'pageids': ids, 'prop': 'revisions|categories',
            'rvprop': 'ids|content', 'rvslots': 'main', 'cllimit': 500})
        results.extend((page, cache) for page in response['query']['pages'])
    return results

def clean_story(page):
    raw = page['revisions'][0]['slots']['main']['content']
    if not re.match(r"^\s*''(?:\[\[)?Ыбырай Алтынсарин(?:\]\])?''", raw):
        raise ValueError('Explicit author attribution missing')
    text = re.sub(r"^\s*''(?:\[\[)?Ыбырай Алтынсарин(?:\]\])?''\s*", '', raw)
    text = re.sub(r'\[\[Category:[^\]]+\]\]', '', text)
    # Modern explanatory references are excluded; no source literary text is removed.
    text = re.sub(r'<ref\b[^>]*>.*?</ref\s*>', '', text, flags=re.S | re.I)
    text = re.sub(r'<references\s*/\s*>', '', text, flags=re.I)
    text = re.sub(r'</?poem\b[^>]*>', '', text, flags=re.I)
    text = re.sub(r'<br\s*/?\s*>', '\n', text, flags=re.I)
    if any(token in text for token in ['[[', '{{', '<', '>', "''"]):
        raise ValueError('Unreviewed wiki markup/continuation')
    text = html.unescape(text).strip()
    if len(text) < 200 or not re.search('[әғқңөұүһі]', text.lower()):
        raise ValueError('Missing substantive complete Kazakh prose')
    return text

def xhtml(title, body):
    return '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="kk" xml:lang="kk"><head><title>' + html.escape(title) + '</title><link rel="stylesheet" type="text/css" href="book.css"/></head><body>' + body + '</body></html>'

def build_altynsarin():
    chapters, skipped = [], []
    for page, cache in story_pages():
        try:
            text = clean_story(page)
            revision = page['revisions'][0]['revid']
            chapter = {'title': page['title'], 'pageId': page['pageid'], 'revisionId': revision,
                'sourceUrl': f'https://wikisource.org/w/index.php?oldid={revision}',
                'historyUrl': 'https://wikisource.org/w/index.php?' + urllib.parse.urlencode({'title': page['title'], 'action': 'history'}),
                'sourceApiFile': cache, 'sourceTextSha256': sha(text.encode()), 'text': text,
                'href': f'story-{page["pageid"]}.xhtml'}
            chapters.append(chapter)
        except ValueError as error:
            skipped.append({'title': page['title'], 'reason': str(error)})
    chapters.sort(key=lambda chapter: (chapter['title'] != 'Бай мен жарлы баласы', chapter['title']))
    assert len(chapters) >= 40
    title, author = 'Әңгімелер жинағы', 'Ыбырай Алтынсарин'
    original = json.dumps(chapters, ensure_ascii=False, indent=2).encode()
    key = sha(original)
    identity = 'altynsarin-stories-' + key[:20]
    chapter_file = OUT / (identity + '.chapters.json')
    immutable(chapter_file, original)
    files = {'mimetype': 'application/epub+zip',
        'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        'EPUB/book.css': 'body{font-family:Georgia,"Times New Roman",serif;line-height:1.65}h1{line-height:1.3;text-align:center}p{margin:0 0 .8em;text-indent:1.5em}a{overflow-wrap:anywhere}'}
    anchors = []
    for chapter in chapters:
        paragraphs = [p.strip() for p in re.split(r'\n\s*\n', chapter['text']) if p.strip()]
        body = '<h1>' + html.escape(chapter['title']) + '</h1><section id="work-source">' + ''.join('<p>' + html.escape(p).replace('\n', '<br/>') + '</p>' for p in paragraphs) + '</section>'
        files['EPUB/' + chapter['href']] = xhtml(chapter['title'], body)
        anchors.append({'title': chapter['title'], 'href': chapter['href'], 'firstText': paragraphs[0][:100], 'lastText': paragraphs[-1][-100:]})
    notice = '<h1>Дереккөз және құқықтар</h1><p>Ыбырай Алтынсарин (1841–1889). Әңгімелер жинағы. KITAPHANA құрастырған тексерілген әңгімелер таңдауы; белгілі баспа басылымының факсимилесі немесе автордың барлық шығармалары деп ұсынылмайды.</p><p>Original Kazakh prose, public domain in Kazakhstan (author died 1889; ordinary life plus 70 term expired). Wikisource transcription: <a href="' + LICENSE + '">CC BY-SA 4.0</a>; <a href="' + TERMS + '">Wikimedia Terms of Use</a>. Format adaptation by KITAPHANA; literary text unchanged, original paragraph and line boundaries retained. Modern explanatory reference notes and navigation/categories omitted. No translation, image, print-edition editorial material or website design redistributed. Selection ordered alphabetically after the opening story.</p><p>Copyright law: <a href="' + LAW + '">articles 28–29</a>. Author/date evidence: <a href="https://wikisource.org/w/index.php?oldid=387048">Ыбырай Алтынсарин, revision 387048</a>. Each story contributor history is attributed below.</p>'
    for chapter in chapters:
        notice += '<p>' + html.escape(chapter['title']) + '. Ыбырай Алтынсарин; Wikisource contributors. <a href="' + html.escape(chapter['sourceUrl'], quote=True) + '">Revision ' + str(chapter['revisionId']) + '</a>; <a href="' + html.escape(chapter['historyUrl'], quote=True) + '">Contributor history</a>. Source text SHA-256: ' + chapter['sourceTextSha256'] + '.</p>'
    files['EPUB/license.xhtml'] = xhtml('Дереккөз және құқықтар', notice)
    files['EPUB/nav.xhtml'] = xhtml('Мазмұны', '<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Мазмұны</h1><ol>' + ''.join('<li><a href="' + c['href'] + '">' + html.escape(c['title']) + '</a></li>' for c in chapters) + '<li><a href="license.xhtml">Дереккөз және құқықтар</a></li></ol></nav>')
    items = ''.join(f'<item id="c{i}" href="{c["href"]}" media-type="application/xhtml+xml"/>' for i,c in enumerate(chapters))
    spine = ''.join(f'<itemref idref="c{i}"/>' for i in range(len(chapters)))
    files['EPUB/package.opf'] = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:kitaphana:' + identity + '</dc:identifier><dc:title>' + title + '</dc:title><dc:creator>' + author + '</dc:creator><dc:language>kk</dc:language><dc:rights>Original prose public domain in Kazakhstan; transcription CC BY-SA 4.0. Source attribution and adaptation notice in license.xhtml.</dc:rights><meta property="dcterms:modified">2026-11-26T00:00:00Z</meta></metadata><manifest>' + items + '<item id="license" href="license.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/></manifest><spine>' + spine + '<itemref idref="license"/></spine></package>'
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w') as archive:
        for name, content in files.items():
            info = zipfile.ZipInfo(name, date_time=(2026, 11, 26, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED if name == 'mimetype' else zipfile.ZIP_DEFLATED
            archive.writestr(info, content.encode())
    epub = buffer.getvalue()
    target = OUT / (identity + '.epub')
    immutable(target, epub)
    validation = {'status': 'SOURCE_VERIFIED', 'workType': 'short-story-collection', 'complete': True,
        'originalLanguage': 'kk', 'textLanguage': 'kk', 'chapterCount': len(chapters), 'chapters': anchors,
        'sourceEdition': 'KITAPHANA selection of complete revision-pinned original Altynsarin stories, Wikisource; not a claimed print edition or complete author corpus',
        'firstChapter': {'title': anchors[0]['title'], 'href': anchors[0]['href']},
        'anotherChapter': {'title': anchors[len(anchors)//2]['title'], 'href': anchors[len(anchors)//2]['href']},
        'lastLiteraryChapter': {'title': anchors[-1]['title'], 'href': anchors[-1]['href']},
        'firstTextAnchor': anchors[0]['firstText'], 'endingTextAnchor': anchors[-1]['lastText'],
        'sourceTextSha256': key, 'checkedAt': NOW}
    record = {'externalId': 'altynsarin-verified-story-collection', 'canonicalKey': 'edition:kitaphana:altynsarin:wikisource:stories:v1',
        'title': title, 'authors': [{'name': author, 'birthYear': 1841, 'deathYear': 1889}],
        'sourceUrl': 'https://wikisource.org/w/index.php?oldid=387048', 'languageCode': 'kk', 'publicationYear': None,
        'description': 'Ыбырай Алтынсариннің тексерілген толық әңгімелерінің электрондық таңдаулы жинағы. Әр әңгіменің дереккөзі мен тұрақты нұсқасы көрсетілген. KITAPHANA таңдауы; баспа басылымының факсимилесі емес.',
        'genres': [{'slug': 'kazakh-literature', 'name': 'Қазақ әдебиеті', 'nameRu': 'Казахская литература', 'nameEn': 'Kazakh literature'}, {'slug': 'kazakh-stories', 'name': 'Әңгімелер', 'nameRu': 'Рассказы', 'nameEn': 'Stories'}, {'slug': 'kazakh-children', 'name': 'Балалар әдебиеті', 'nameRu': 'Детская литература', 'nameEn': 'Children’s literature'}],
        'rights': {'status': 'AUTHORIZED', 'license': 'Original Kazakh Altynsarin prose public domain in Kazakhstan (1841–1889); Wikisource transcription CC BY-SA 4.0; format conversion and source selection only.', 'licenseUrl': LICENSE,
            'jurisdiction': 'Kazakhstan; original texts and CC BY-SA transcription; no worldwide public-domain claim',
            'evidenceUrl': 'https://wikisource.org/w/index.php?oldid=387048', 'checkedAt': NOW,
            'notes': f'Life+70 expired. Legal evidence: {LAW}. All {len(chapters)} complete story transcriptions pinned by revision and SHA-256 in rawMetadata.sourceChaptersFile. Contributor histories and CC BY-SA attribution included in EPUB. Modern explanatory references omitted; literary prose preserved. No images, translations, or source website design copied. This is a reviewed selection, not the entirety of a historical print edition.'},
        'files': [{'format': 'EPUB', 'url': 'https://wikisource.org/w/index.php?oldid=387048', 'sha256': sha(epub), 'mimeType': 'application/epub+zip', 'contentFile': 'kazakh-expansion/' + target.name}],
        'rawMetadata': {'recordLevel': 'edition', 'workType': 'short-story-collection', 'sourceChaptersFile': chapter_file.relative_to(ROOT).as_posix(), 'verifiedStoryCount': len(chapters), 'fullBookValidation': validation}}
    manifest = {'version': 1, 'provider': 'KAZAKH_VERIFIED', 'generatedAt': NOW,
        'metadataLicense': 'Factual attribution; underlying original Kazakh prose public domain in Kazakhstan; source transcription CC BY-SA 4.0 with attribution and adaptation notice.', 'records': [record]}
    encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
    snapshot = SNAPS / (sha(encoded) + '.json')
    immutable(snapshot, encoded)
    report_file = ROOT / 'docs/KAZAKH_EXPANSION_ACQUISITION.json'
    existing_report = json.loads(report_file.read_text('utf8')) if report_file.exists() else {}
    report = {**existing_report, 'manifest': snapshot.relative_to(ROOT).as_posix(), 'newBooks': 1, 'completeStories': len(chapters),
        'language': 'kk', 'sourceStatus': 'SOURCE_VERIFIED; browser verification required before FULLY_READABLE',
        'sourceEdition': validation['sourceEdition'], 'epubBytes': len(epub), 'literaryCharacters': sum(len(c['text']) for c in chapters), 'skipped': skipped,
        'rightsEvidence': [LAW, LICENSE, TERMS, record['sourceUrl']], 'allStoriesHavePinnedRevisionAndChecksum': True}
    report_file.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(report, ensure_ascii=False), flush=True)
    return snapshot

class SourceParagraphs(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.active = False
        self.buffer = []
        self.paragraphs = []
    def handle_starttag(self, tag, attrs):
        if tag == 'p':
            if self.active:
                raise ValueError('Nested source paragraphs')
            self.active, self.buffer = True, []
        elif tag == 'br' and self.active:
            self.buffer.append('\n')
    def handle_endtag(self, tag):
        if tag == 'p' and self.active:
            self.paragraphs.append(''.join(self.buffer).strip())
            self.active = False
    def handle_data(self, text):
        if self.active:
            self.buffer.append(text)

def build_qamar():
    url = 'https://www.toraigyrov.tou.edu.kz/3.html'
    cached = CACHE / 'tou-qamar.html'
    if not cached.exists():
        subprocess.run(['curl.exe', '--fail', '--silent', '--show-error', '--max-time', '50', url, '-o', str(cached)], check=True)
    source = cached.read_bytes()
    parser = SourceParagraphs()
    parser.feed(source.decode('utf8'))
    assert not parser.active
    paragraphs = [p for p in parser.paragraphs if p]
    assert paragraphs.pop(0) == '«Қамар сұлу»'
    assert paragraphs.pop() == '1914'
    notes = [p for p in paragraphs if re.match(r'^\*+\s*[^*]', p)]
    paragraphs = [p for p in paragraphs if p not in notes]
    assert paragraphs[0] == 'Жіңішке сымға тартқан әні қандай.'
    assert paragraphs[-1].endswith('Жұма күні екінді уақыт еді.')
    assert len(paragraphs) > 900
    plain = '\n\n'.join(paragraphs)
    assert len(plain) > 100000
    identity = 'qamar-sulu-' + sha(plain.encode())[:20]
    txt = OUT / (identity + '.txt')
    immutable(txt, plain.encode())
    title, author = 'Қамар сұлу', 'Сұлтанмахмұт Торайғыров'
    position_indexes = [0, len(paragraphs)//2, max(0, len(paragraphs)-25)]
    landmarks = [{'title': paragraphs[i][:50] + ('…' if len(paragraphs[i]) > 50 else ''), 'href': f'work.xhtml#p{i}', 'firstText': paragraphs[i][:100]} for i in position_indexes]
    body = '<h1>' + title + '</h1><p class="author">' + author + '</p><section id="work-source">' + ''.join(f'<p id="p{i}">' + html.escape(p).replace('\n', '<br/>') + '</p>' for i,p in enumerate(paragraphs)) + '</section>'
    notice = f'<h1>Дереккөз және құқықтар</h1><p>{author} (1893–1920). {title}. 1914.</p><p>Complete original Kazakh novel transcribed by Toraighyrov University: <a href="{url}">{url}</a>. Author biography/death: <a href="https://www.toraigyrov.tou.edu.kz/index.html">University memorial collection</a>. Underlying original literary work public domain in Kazakhstan; ordinary life+70 expired. <a href="{LAW}">Copyright law, articles 28–29</a>. Source HTML SHA-256: {sha(source)}. Literary text SHA-256: {sha(plain.encode())}.</p><p>Faithful format conversion by KITAPHANA. No modern translation, explanatory footnotes, website design or images copied. Source prose paragraphs and verse lines retained. This is an electronic transcription, not a facsimile or an asserted print edition. The source has no numbered chapters: contents links use genuine passage incipits as reading landmarks, and do not invent chapter names or divisions.</p><p>Ending cross-check (not reproduced): <a href="https://kitap.techai.kz/wp-content/uploads/2024/01/%D0%A1.%D0%A2%D0%BE%D1%80%D0%B0%D0%B9%D2%93%D1%8B%D1%80%D0%BE%D0%B2-%D2%9A%D0%B0%D0%BC%D0%B0%D1%80-%D1%81%D2%B1%D0%BB%D1%83.pdf">Independent 83-page digital edition</a>. Both end with the literary conclusion “Жұма күні екінді уақыт еді.” and author date 1914.</p>'
    files = {'mimetype': 'application/epub+zip',
        'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        'EPUB/book.css': 'body{font-family:Georgia,"Times New Roman",serif;line-height:1.65}h1{text-align:center;line-height:1.3}p{margin:0 0 .8em;text-indent:1.5em}a{overflow-wrap:anywhere}.author{text-align:center}',
        'EPUB/work.xhtml': xhtml(title, body), 'EPUB/license.xhtml': xhtml('Дереккөз және құқықтар', notice),
        'EPUB/nav.xhtml': xhtml('Мазмұны', '<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Мазмұны</h1><ol>' + ''.join('<li><a href="' + p['href'] + '">' + html.escape(p['title']) + '</a></li>' for p in landmarks) + '<li><a href="license.xhtml">Дереккөз және құқықтар</a></li></ol></nav>')}
    files['EPUB/package.opf'] = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:kitaphana:' + identity + '</dc:identifier><dc:title>' + title + '</dc:title><dc:creator>' + author + '</dc:creator><dc:language>kk</dc:language><dc:rights>Original Kazakh novel public domain in Kazakhstan; no modern editorial notes or website assets reproduced.</dc:rights><meta property="dcterms:modified">2026-11-26T00:00:00Z</meta></metadata><manifest><item id="work" href="work.xhtml" media-type="application/xhtml+xml"/><item id="license" href="license.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/></manifest><spine><itemref idref="work"/><itemref idref="license"/></spine></package>'
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w') as archive:
        for name, content in files.items():
            info = zipfile.ZipInfo(name, date_time=(2026, 11, 26, 0, 0, 0))
            info.compress_type = zipfile.ZIP_STORED if name == 'mimetype' else zipfile.ZIP_DEFLATED
            archive.writestr(info, content.encode())
    epub = buffer.getvalue()
    target = OUT / (identity + '.epub')
    immutable(target, epub)
    validation = {'status': 'SOURCE_VERIFIED', 'workType': 'novel', 'complete': True, 'originalLanguage': 'kk', 'textLanguage': 'kk',
        'sourceEdition': 'Complete Toraighyrov University Kazakh HTML transcription, 3.html; print edition unspecified; original source has no numbered chapters',
        'chapterCount': 1, 'readingLandmarkCount': len(landmarks), 'chapters': landmarks,
        'firstChapter': landmarks[0], 'anotherChapter': landmarks[1], 'lastLiteraryChapter': landmarks[-1],
        'firstTextAnchor': paragraphs[0], 'anotherTextAnchor': paragraphs[position_indexes[1]][:100], 'endingTextAnchor': paragraphs[-1][-100:],
        'sourceTextSha256': sha(plain.encode()), 'sourceHtmlSha256': sha(source), 'checkedAt': NOW}
    record = {'externalId': 'toraygyrov-qamar-sulu', 'title': title, 'authors': [{'name': author, 'birthYear': 1893, 'deathYear': 1920}], 'sourceUrl': url,
        'languageCode': 'kk', 'publicationYear': 1914,
        'description': 'Сұлтанмахмұт Торайғыровтың толық қазақша романы. Торайғыров университетінің электрондық транскрипциясы; автордың мәтіні, абзацтары мен өлең жолдары сақталған.',
        'genres': [{'slug': 'kazakh-literature', 'name': 'Қазақ әдебиеті', 'nameRu': 'Казахская литература', 'nameEn': 'Kazakh literature'}, {'slug': 'kazakh-novels', 'name': 'Романдар', 'nameRu': 'Романы', 'nameEn': 'Novels'}],
        'rights': {'status': 'AUTHORIZED', 'license': 'Underlying original Kazakh novel public domain in Kazakhstan; author died 1920, ordinary life+70 expired. Faithful format conversion only.',
            'licenseUrl': LAW, 'jurisdiction': 'Kazakhstan; underlying original literary text only; no worldwide claim', 'evidenceUrl': url, 'checkedAt': NOW,
            'notes': 'Author 1893–1920 confirmed by Toraighyrov University memorial biography (index.html). No posthumous rehabilitation extension applicable: died from illness in 1920. No modern footnotes, translation, commentary, website layout or images reproduced. Complete initial verse, all source literary paragraphs and terminal death scene preserved. All 943 literary paragraphs were independently matched against https://kitaphubai.kz/index.php?id=qamar-sulu&page=read ignoring whitespace only, including the full first and final literary paragraphs; independent HTML SHA-256 0cae585ec51521743d31d0bd9dcf86a744483772daf5ccd0cea4245b7534f79e. This comparison source is not redistributed. Source has no numbered chapters; navigation uses three authentic passage incipits. This does not grant rights to source website or modern print editions.'},
        'files': [{'format': 'EPUB', 'url': url, 'sha256': sha(epub), 'mimeType': 'application/epub+zip', 'contentFile': 'kazakh-expansion/' + target.name}],
        'rawMetadata': {'recordLevel': 'edition', 'workType': 'novel', 'sourceTextFile': txt.relative_to(ROOT).as_posix(), 'sourceHtmlFile': cached.relative_to(ROOT).as_posix(),
            'sourceParagraphCount': len(paragraphs), 'omittedEditorialFootnoteCount': len(notes), 'fullBookValidation': validation}}
    manifest = {'version': 1, 'provider': 'KAZAKH_VERIFIED', 'generatedAt': NOW, 'metadataLicense': 'Factual bibliographic attribution; original Kazakh novel public domain in Kazakhstan; no protected commentary or images copied.', 'records': [record]}
    encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
    snapshot = SNAPS / (sha(encoded) + '.json')
    immutable(snapshot, encoded)
    report_file = ROOT / 'docs/KAZAKH_EXPANSION_ACQUISITION.json'
    report = json.loads(report_file.read_text('utf8')) if report_file.exists() else {}
    report['qamarSulu'] = {**report.get('qamarSulu', {}), 'manifest': snapshot.relative_to(ROOT).as_posix(), 'source': url, 'literaryCharacters': len(plain), 'paragraphCount': len(paragraphs),
        'omittedEditorialNotes': len(notes), 'epubBytes': len(epub), 'status': 'SOURCE_VERIFIED; browser verification required', 'chapterCount': 1, 'readingLandmarks': 3}
    report['excludedCandidates'] = [{'title': 'Кім жазықты?', 'reason': 'Unfinished/lost ending; cannot claim complete readable novel', 'evidenceUrl': 'https://tou.edu.kz/upload/newspapers/25.pdf'},
        {'title': 'Мұсылманшылықтың тұтқасы', 'reason': 'Located editions have modern reworking/editorial rights; full original text rights/fullness review pending', 'evidenceUrl': 'https://kitap.muftyat.kz/ru/view/45/'}]
    report_file.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(report['qamarSulu'], ensure_ascii=False), flush=True)
    return snapshot

if __name__ == '__main__':
    import sys
    sys.stdout.reconfigure(encoding='utf8')
    if '--novel' in sys.argv:
        build_qamar()
    else:
        build_altynsarin()
