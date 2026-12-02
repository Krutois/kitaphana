"""Convert the complete 45-word Kazakh public-domain original, not a translation.

The website's layout, images and editorial material are not redistributed.
Immutable source text/EPUB bytes and chapter-level verification are retained.
"""
from html.parser import HTMLParser
import datetime, hashlib, html, io, json, pathlib, re, subprocess, zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
URL = 'https://www.kunanbaev.kz/k'
LAW = 'https://www.wipo.int/wipolex/en/legislation/details/22603'
CACHE = ROOT / '.local/import-cache/abai-karasoz-full.html'
OUT = ROOT / 'data/sources/files/karasoz'
SNAPS = ROOT / 'data/sources/snapshots/full-books'
for folder in (CACHE.parent, OUT, SNAPS):
    folder.mkdir(parents=True, exist_ok=True)
if not CACHE.exists():
    subprocess.run(['curl.exe', '--fail', '--silent', '--show-error', '--max-time', '60', URL, '-o', str(CACHE)], check=True)

class Paragraphs(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth, self.ignored, self.blocks, self.buf = 0, 0, [], []
    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style'):
            self.ignored += 1
        if tag in ('p', 'h1', 'h2', 'h3') and not self.ignored:
            self.depth += 1
            if self.depth == 1:
                self.buf = []
        if tag == 'br' and self.depth:
            self.buf.append('\n')
    def handle_data(self, value):
        if self.depth and not self.ignored:
            self.buf.append(value)
    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.ignored = max(0, self.ignored - 1)
        if tag in ('p', 'h1', 'h2', 'h3') and self.depth:
            self.depth -= 1
            if not self.depth:
                self.blocks.append(''.join(self.buf).strip())

parser = Paragraphs()
source = CACHE.read_bytes()
parser.feed(source.decode('utf8'))
assert parser.blocks[0] == 'Қара сөздер'
units = ['БІРІНШІ', 'ЕКІНШІ', 'ҮШІНШІ', 'ТӨРТІНШІ', 'БЕСІНШІ', 'АЛТЫНШЫ', 'ЖЕТІНШІ', 'СЕГІЗІНШІ', 'ТОҒЫЗЫНШЫ']
expected = [word + ' СӨЗ' for word in units] + ['ОНЫНШЫ СӨЗ']
expected += ['ОН ' + word + ' СӨЗ' for word in units] + ['ЖИЫРМАСЫНШЫ СӨЗ']
expected += ['ЖИЫРМА ' + word + ' СӨЗ' for word in units] + ['ОТЫЗЫНШЫ СӨЗ']
expected += ['ОТЫЗ ' + word + ' СӨЗ' for word in units] + ['ҚЫРҚЫНШЫ СӨЗ']
expected += ['ҚЫРЫҚ ' + word + ' СӨЗ' for word in units[:5]]
chapters = []
for block in parser.blocks[1:]:
    if block in expected:
        chapters.append({'title': block, 'paragraphs': []})
    else:
        assert chapters and block, 'Unexpected empty/outside literary block'
        chapters[-1]['paragraphs'].append(block)
assert [part['title'] for part in chapters] == expected and len(chapters) == 45
assert all(part['paragraphs'] for part in chapters)
assert chapters[0]['paragraphs'][0].startswith('Бұл жасқа келгенше жақсы өткіздік пе')
assert chapters[-1]['paragraphs'][-1].endswith('көзбен көріп, ақылмен біліп.')
plain = '\n\n'.join(part['title'] + '\n\n' + '\n\n'.join(part['paragraphs']) for part in chapters)
assert len(plain) > 100000 and all(letter in plain.lower() for letter in 'әғқңөұүһі')
sha = lambda value: hashlib.sha256(value).hexdigest()
identity = 'karasoz-' + sha(plain.encode())[:20]
def immutable(target, data):
    if target.exists() and target.read_bytes() != data:
        raise ValueError('Immutable file collision: ' + str(target))
    target.write_bytes(data)
txt = OUT / (identity + '.txt')
immutable(txt, plain.encode())
chapter_file = OUT / (identity + '.chapters.json')
immutable(chapter_file, (json.dumps(chapters, ensure_ascii=False, indent=2) + '\n').encode())

def xhtml(title, content):
    return '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="kk" xml:lang="kk"><head><title>' + html.escape(title) + '</title><link rel="stylesheet" href="book.css" type="text/css"/></head><body>' + content + '</body></html>'

files = {'mimetype': 'application/epub+zip', 'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', 'EPUB/book.css': 'body{font-family:Georgia,"Times New Roman",serif;line-height:1.65}h1{line-height:1.3;text-align:center}p{margin:0 0 .8em;text-indent:1.5em}a{overflow-wrap:anywhere}'}
anchors = []
for i, part in enumerate(chapters, 1):
    href = f'chapter-{i:02}.xhtml'
    files['EPUB/' + href] = xhtml(part['title'], '<h1>' + html.escape(part['title']) + '</h1><section id="work-source">' + ''.join('<p>' + html.escape(p).replace('\n', '<br/>') + '</p>' for p in part['paragraphs']) + '</section>')
    anchors.append({'href': href, 'title': part['title'], 'firstText': part['paragraphs'][0][:100], 'lastText': part['paragraphs'][-1][-100:]})
notice = '<h1>Дереккөз және құқықтар</h1><p>Абай Құнанбайұлы (1845–1904). Қара сөздер. Қазақша түпнұсқаның барлық 45 сөзі.</p><p>Дереккөз: <a href="' + URL + '">' + URL + '</a>. Электрондық транскрипция; баспа басылымының факсимилесі емес, ISBN/баспа жылы белгісіз. Мәтін аударылған немесе қысқартылған жоқ; дереккөздегі атаулар мен абзацтар сақталған.</p><p>Original literary text: public domain in Kazakhstan; author died in 1904. No modern translation, critical commentary, website layout, images or scholarly edition copied. This does not assert a license over the website itself. Format conversion only, KITAPHANA 2026. Source text SHA-256: ' + sha(plain.encode()) + '. Legal evidence: <a href="' + LAW + '">Kazakhstan copyright law, articles 28–29</a>.</p>'
files['EPUB/license.xhtml'] = xhtml('Дереккөз және құқықтар', notice)
files['EPUB/nav.xhtml'] = xhtml('Мазмұны', '<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Мазмұны</h1><ol>' + ''.join('<li><a href="' + a['href'] + '">' + a['title'] + '</a></li>' for a in anchors) + '<li><a href="license.xhtml">Дереккөз және құқықтар</a></li></ol></nav>')
items = ''.join(f'<item id="c{i}" href="{a["href"]}" media-type="application/xhtml+xml"/>' for i, a in enumerate(anchors))
spine = ''.join(f'<itemref idref="c{i}"/>' for i in range(45))
files['EPUB/package.opf'] = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:kitaphana:' + identity + '</dc:identifier><dc:title>Қара сөздер</dc:title><dc:creator>Абай Құнанбайұлы</dc:creator><dc:language>kk</dc:language><dc:rights>Underlying original text public domain in Kazakhstan. See source/rights notice.</dc:rights><meta property="dcterms:modified">2026-11-17T00:00:00Z</meta></metadata><manifest>' + items + '<item id="license" href="license.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/></manifest><spine>' + spine + '<itemref idref="license"/></spine></package>'
buffer = io.BytesIO()
with zipfile.ZipFile(buffer, 'w') as archive:
    for name, content in files.items():
        info = zipfile.ZipInfo(name, date_time=(2026, 11, 17, 0, 0, 0))
        info.compress_type = zipfile.ZIP_STORED if name == 'mimetype' else zipfile.ZIP_DEFLATED
        archive.writestr(info, content.encode())
epub = buffer.getvalue()
target = OUT / (identity + '.epub')
immutable(target, epub)
now = datetime.datetime.now(datetime.timezone.utc).isoformat()
validation = {'status': 'SOURCE_VERIFIED', 'workType': 'nonfiction', 'complete': True, 'originalLanguage': 'kk', 'textLanguage': 'kk', 'sourceEdition': 'Complete 45-word Kazakh HTML transcription, kunanbaev.kz; print edition unspecified', 'chapterCount': 45, 'chapters': anchors, 'firstText': anchors[0]['firstText'], 'lastText': anchors[-1]['lastText'], 'sourceTextSha256': sha(plain.encode()), 'sourceHtmlSha256': sha(source), 'checkedAt': now}
validation.update({'firstChapter': {'title': anchors[0]['title'], 'href': anchors[0]['href']}, 'anotherChapter': {'title': anchors[22]['title'], 'href': anchors[22]['href']}, 'lastLiteraryChapter': {'title': anchors[-1]['title'], 'href': anchors[-1]['href']}, 'firstTextAnchor': anchors[0]['firstText'], 'endingTextAnchor': anchors[-1]['lastText']})
record = {'externalId': 'abai-qara-sozder', 'title': 'Қара сөздер', 'authors': [{'name': 'Абай Құнанбайұлы', 'birthYear': 1845, 'deathYear': 1904}], 'sourceUrl': URL, 'languageCode': 'kk', 'publicationYear': None, 'description': 'Абайдың 45 қара сөзінен тұратын толық қазақша философиялық прозасы. Дереккөздегі абзацтары мен бөлім атаулары сақталған электрондық транскрипция.', 'genres': [{'slug': 'kazakh-literature', 'name': 'Қазақ әдебиеті', 'nameRu': 'Казахская литература', 'nameEn': 'Kazakh literature'}, {'slug': 'kazakh-philosophy', 'name': 'Философия', 'nameRu': 'Философия', 'nameEn': 'Philosophy'}], 'rights': {'status': 'AUTHORIZED', 'license': 'Underlying original Kazakh literary text public domain in Kazakhstan (author 1845–1904); format conversion only, no modern translation/commentary/site design copied.', 'licenseUrl': LAW, 'jurisdiction': 'Kazakhstan; underlying original only; no worldwide guarantee', 'evidenceUrl': URL, 'notes': 'Articles 28–29; ordinary life+70 expired. Identity/death: https://abaiacademy.kz/ru/biblioteka/pisma-i-rukopisi . All 45 source headings and all literary paragraphs preserved. Source is an unnumbered digital transcription, not a claimed print edition. No blanket copyright permission over source website or other editions asserted.', 'checkedAt': now}, 'files': [{'format': 'EPUB', 'url': URL, 'sha256': sha(epub), 'mimeType': 'application/epub+zip', 'contentFile': 'karasoz/' + target.name}], 'rawMetadata': {'recordLevel': 'edition', 'workType': 'nonfiction', 'sourceTextFile': txt.relative_to(ROOT).as_posix(), 'sourceChaptersFile': chapter_file.relative_to(ROOT).as_posix(), 'fullBookValidation': validation}}
manifest = {'version': 1, 'provider': 'KAZAKH_VERIFIED', 'generatedAt': now, 'metadataLicense': 'Factual attribution; underlying original Kazakh text public domain in Kazakhstan; no modern commentary or website assets redistributed.', 'records': [record]}
encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
output = SNAPS / (sha(encoded) + '.json')
immutable(output, encoded)
print(json.dumps({'manifest': output.relative_to(ROOT).as_posix(), 'chapters': 45, 'paragraphs': sum(len(c['paragraphs']) for c in chapters), 'characters': len(plain), 'epubBytes': len(epub), 'sourceStatus': 'SOURCE_VERIFIED; reader validation pending'}, ensure_ascii=True))
