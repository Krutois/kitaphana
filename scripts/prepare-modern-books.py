"""Cache author-authorized modern novels and make faithful, inert EPUB editions.

No literary text is generated, translated, shortened or edited. Original source
packages and per-spine text hashes are retained; browser proof is still required.
The NC licenses permit this project's free, noncommercial library use only.
"""
import datetime, hashlib, html, io, json, pathlib, posixpath, re, subprocess, time, urllib.parse, zipfile
from lxml import etree, html as LH

ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local/import-cache/modern'
FILES = ROOT / 'data/sources/files/modern'
SNAPS = ROOT / 'data/sources/snapshots/modern'
for folder in (CACHE, FILES, SNAPS): folder.mkdir(parents=True, exist_ok=True)
NOW = datetime.datetime.now(datetime.timezone.utc).isoformat()
BOOKS = [
 ('littlebrother', 'Little Brother', 2008, 'by-nc-sa/3.0', ['Cory Doctorow']),
 ('makers', 'Makers', 2009, 'by-nc-sa/3.0', ['Cory Doctorow']),
 ('homeland', 'Homeland', 2013, 'by-nc-nd/3.0', ['Cory Doctorow']),
 ('pc', 'Pirate Cinema', 2012, 'by-nc-nd/3.0', ['Cory Doctorow']),
 ('rotn', 'The Rapture of the Nerds', 2012, 'by-nc-nd/3.0', ['Cory Doctorow', 'Charles Stross']),
 ('ftw', 'For the Win', 2010, 'by-nc-sa/3.0', ['Cory Doctorow']),
 ('est', 'Eastern Standard Tribe', 2004, 'by-nc-sa/1.0', ['Cory Doctorow']),
 ('down', 'Down and Out in the Magic Kingdom', 2003, 'by-nc-sa/1.0', ['Cory Doctorow']),
 ('someone', 'Someone Comes to Town, Someone Leaves Town', 2005, 'by-nc-sa/2.0', ['Cory Doctorow']),
]
sha = lambda data: hashlib.sha256(data).hexdigest()
normalize = lambda value: re.sub(r'\s+', ' ', value).strip()

def fetch(url, target):
    if target.exists(): return target.read_bytes()
    temporary = target.with_suffix(target.suffix + '.partial')
    subprocess.run(['curl.exe', '-L', '--fail', '--silent', '--show-error', '--max-time', '60',
        '--user-agent', 'KITAPHANA/1.0 (licensed library source verification)', url, '-o', str(temporary)], check=True)
    if temporary.stat().st_size > 25 * 1024 * 1024: raise ValueError('Source too large')
    temporary.replace(target)
    time.sleep(1)
    return target.read_bytes()

def immutable(target, data):
    if target.exists():
        if target.read_bytes() != data: raise ValueError('Immutable collision: ' + str(target))
    else: target.write_bytes(data)

def localname(element): return etree.QName(element).localname if isinstance(element.tag, str) else ''
def paragraphs(document):
    return [e for e in document.iter() if localname(e) == 'p' and len(normalize(''.join(e.itertext()))) > 60]

def prepare(spec):
    slug, title, year, license_id, authors = spec
    page_url = 'https://craphound.com/' + slug + '/download/'
    page = fetch(page_url, CACHE / (slug + '.html')).decode('utf8')
    links = [urllib.parse.urljoin(page_url, html.unescape(link)).replace('http://craphound.com/', 'https://craphound.com/')
        for link in re.findall(r'href=["\']([^"\']+)', page) if link.endswith('.epub') and 'DANSK' not in link and 'fixed' not in link]
    source_url = next(link for link in links if urllib.parse.urlparse(link).hostname == 'craphound.com')
    original = fetch(source_url, CACHE / (slug + '.epub'))
    license_url = 'https://creativecommons.org/licenses/' + license_id + '/'
    allowed = set('div p span em strong b i u small big h1 h2 h3 h4 h5 h6 blockquote section article ul ol li dl dt dd table thead tbody tr td th sup sub a br hr pre code center'.split())
    docs, preserved, headings = [], [], []
    with zipfile.ZipFile(io.BytesIO(original)) as archive:
        opf_name = next(n for n in archive.namelist() if n.endswith('.opf'))
        opf = etree.fromstring(archive.read(opf_name))
        items = {e.get('id'): e.attrib for e in opf.iter() if localname(e) == 'item'}
        spine = [items[e.get('idref')]['href'] for e in opf.iter() if localname(e) == 'itemref']
        raw_joined = '\n'.join(archive.read(posixpath.join(posixpath.dirname(opf_name), name)).decode('utf8') for name in spine)
        if not re.search(r'creativecommons\.org/licenses/' + re.escape(license_id), page + raw_joined, re.I):
            # Some older sources spell out the exact license in the document.
            if not (slug in ('est', 'down', 'someone') and re.search('Attribution.NonCommercial.ShareAlike', raw_joined, re.I)):
                raise ValueError('Exact license not found in source edition')
        if title.lower().replace('the ', '') not in normalize(' '.join(opf.itertext()) + ' ' + LH.fromstring(raw_joined.encode('utf8')).text_content()).lower().replace('the ', ''):
            raise ValueError('Title mismatch')
        for name in spine:
            # Feedbooks promotional catalog is not part of the author-licensed work.
            if name in ('similar.xml', 'feedbooks.xml'): continue
            source_path = posixpath.join(posixpath.dirname(opf_name), name)
            source = archive.read(source_path)
            original_doc = LH.document_fromstring(source)
            body = original_doc.find('body')
            if body is None: raise ValueError('Source body missing')
            for bad in list(body.xpath('.//script|.//style|.//iframe|.//object|.//form')): bad.drop_tree()
            for image in list(body.xpath('.//img|.//svg')): image.drop_tree()
            before = normalize(body.text_content())
            if not before: continue
            clean = etree.Element('div')
            clean.text = body.text
            def clone(node):
                tag = localname(node).lower()
                if not tag: return None
                element = etree.Element(tag if tag in allowed else 'span')
                element.text, element.tail = node.text, node.tail
                if node.get('id'): element.set('id', node.get('id'))
                for child in node:
                    value = clone(child)
                    if value is not None: element.append(value)
                if tag == 'a' and node.get('href'):
                    target = urllib.parse.urljoin(source_url, node.get('href'))
                    target = re.sub('^http:', 'https:', target)
                    if target.startswith('https://'): element.set('href', target)
                return element
            for node in body:
                value = clone(node)
                if value is not None: clean.append(value)
            after = normalize(''.join(clean.itertext()))
            if before != after: raise ValueError('Literary text changed in conversion')
            index = len(docs)
            filename = f'part-{index}.xhtml'
            for ordinal, paragraph in enumerate(paragraphs(clean)):
                paragraph.set('id', f'paragraph-{ordinal}')
            for ordinal, heading in enumerate([e for e in clean.iter() if localname(e) in ('h1', 'h2', 'h3')]):
                text = normalize(''.join(heading.itertext()))
                if text:
                    heading.set('id', f'heading-{ordinal}')
                    headings.append({'title': text, 'href': filename + '#heading-' + str(ordinal), 'doc': index})
            docs.append(clean)
            preserved.append({'sourcePath': source_path, 'sourceSha256': sha(source), 'normalizedTextSha256': sha(before.encode()), 'characters': len(before)})
        total = sum(item['characters'] for item in preserved)
        if total < 100000: raise ValueError('Not a full novel')
    # Only source headings are chapter labels. Incipits are reading landmarks.
    patterns = {'littlebrother': r'^(Chapter \d+|Epilogue)$', 'makers': r'^PART [IVX]+$',
        'homeland': r'^(Chapter \d+\.|Epilogue)$', 'pc': r'^(Prologue:|Chapter \d+:|Epilogue:)',
        'rotn': r'^(Jury Service|Appeals Court|Parole Board|Epilogue: Verdict)$',
        'ftw': r'^Part [IVX]+:', 'down': r'^(Prologue|Chapter \d+)$'}
    chapters = [h for h in headings if re.search(patterns.get(slug, r'(?!)'), h['title'])]
    if not chapters:
        # The source uses unnumbered segments. Do not invent numbered chapters.
        long_docs = [i for i, doc in enumerate(docs) if len(normalize(''.join(doc.itertext()))) > 20000]
        if not long_docs: raise ValueError('No substantive source segments')
        index = long_docs[0]
        candidates = paragraphs(docs[index])
        if len(candidates) < 20: raise ValueError('Source needs individual chapter review')
        candidates = [candidates[10], candidates[len(candidates)//2], candidates[-10]]
        chapters = [{'title': normalize(''.join(p.itertext()))[:95], 'href': f'part-{index}.xhtml#' + p.get('id'), 'doc': index} for p in candidates]
    def first_paragraph(chapter):
        doc = docs[chapter['doc']]
        nodes = list(doc.iter()); fragment = chapter['href'].split('#')[-1]
        start = next(i for i,e in enumerate(nodes) if e.get('id') == fragment)
        return next(e for e in nodes[start:] if localname(e) == 'p' and len(normalize(''.join(e.itertext()))) > 15)
    for chapter in chapters:
        chapter['firstText'] = normalize(''.join(first_paragraph(chapter).itertext()))[:90]
    first, middle, last = chapters[0], chapters[len(chapters)//2], chapters[-1]
    # Independently reviewed author prose boundaries: chapter bookstore dedications
    # and the Homeland epilogue's trailing store promotion are not literary text.
    first_overrides = {'littlebrother': ('OPS/main5.xml', 2), 'ftw': ('in0_split_007.htm', 3)}
    if slug in first_overrides:
        path, ordinal = first_overrides[slug]
        index = next(i for i,item in enumerate(preserved) if item['sourcePath'] == path)
        first['firstText'] = normalize(''.join(paragraphs(docs[index])[ordinal].itertext()))[:90]
    last_index = last['doc']
    # Author prose can span several original EPUB files within one named part.
    if slug == 'ftw':
        last_index = next(i for i, p in enumerate(preserved) if p['sourcePath'].endswith('in0_split_012.htm'))
    if slug == 'homeland':
        ending = paragraphs(docs[last_index])[22]
    else:
        ending = [e for e in docs[last_index].iter() if localname(e) == 'p' and len(normalize(''.join(e.itertext()))) > 15][-1]
    if not ending.get('id'): ending.set('id', 'literary-ending')
    ending_text = normalize(''.join(ending.itertext()))
    if slug == 'est':
        # Review required to distinguish the novel ending from appended license.
        raise ValueError('Unchaptered edition requires explicit literary boundary review')
    ending_landmark = {'title': ending_text[:95], 'href': f'part-{last_index}.xhtml#' + ending.get('id'), 'doc': last_index, 'firstText': ending_text[:90]}
    chapters.append(ending_landmark)
    validation = {'status': 'SOURCE_VERIFIED', 'complete': True, 'workType': 'novel', 'textLanguage': 'en',
        'sourceEdition': 'Author-hosted Creative Commons EPUB; faithful inert reflow, no cover artwork, literary text unchanged',
        'firstChapter': {k:first[k] for k in ('title','href')}, 'anotherChapter': {k:middle[k] for k in ('title','href')},
        'lastLiteraryChapter': {k:ending_landmark[k] for k in ('title','href')},
        'firstTextAnchor': first['firstText'], 'anotherTextAnchor': middle['firstText'], 'endingTextAnchor': ending_text[-90:],
        'chapters': [{k:c[k] for k in ('title','href','firstText')} for c in chapters],
        'chapterCount': len(chapters)-1, 'sourceEpubSha256': sha(original), 'sourcePackagePath': opf_name,
        'sourceDownloadUrl': source_url, 'sourcePageSha256': sha(page.encode()), 'preservedSourceSpine': preserved,
        'completeNormalizedTextCharacters': total, 'checkedAt': NOW}
    def xhtml(name, body): return '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>' + html.escape(name) + '</title><link rel="stylesheet" href="book.css"/></head><body>' + body + '</body></html>'
    assets = {'mimetype':'application/epub+zip', 'META-INF/container.xml':'<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        'EPUB/book.css':'body{font-family:Georgia,serif;line-height:1.65}p{margin:.7em 0}h1,h2,h3{line-height:1.3}a{overflow-wrap:anywhere}pre{white-space:pre-wrap}'}
    for i,doc in enumerate(docs): assets[f'EPUB/part-{i}.xhtml'] = xhtml(title, etree.tostring(doc, encoding='unicode', method='xml'))
    attribution = '<h1>Source and license</h1><p>' + html.escape(title + ' — ' + ', '.join(authors)) + '</p><p><a href="' + license_url + '">' + license_id.upper() + '</a>. Free noncommercial library distribution only; no DRM. No literary changes. Technical reflow conversion by KITAPHANA, source headings and literary text preserved. Original author license and acknowledgements retained. Publisher cover art and converter promotional catalog excluded.</p><p><a href="' + source_url + '">Original author-hosted EPUB</a>; <a href="' + page_url + '">Author permission</a>. Original SHA-256: ' + sha(original) + '.</p>'
    assets['EPUB/attribution.xhtml'] = xhtml('Source and license', attribution)
    assets['EPUB/nav.xhtml'] = xhtml('Contents', '<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Contents</h1><ol>' + ''.join('<li><a href="' + html.escape(c['href'], quote=True) + '">' + html.escape(c['title']) + '</a></li>' for c in chapters) + '<li><a href="attribution.xhtml">Source and license</a></li></ol></nav>')
    manifest = ''.join(f'<item id="p{i}" href="part-{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(len(docs)))
    spine = ''.join(f'<itemref idref="p{i}"/>' for i in range(len(docs)))
    assets['EPUB/package.opf'] = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:kitaphana:modern:' + slug + ':' + sha(original)[:20] + '</dc:identifier><dc:title>' + html.escape(title) + '</dc:title>' + ''.join('<dc:creator>' + html.escape(a) + '</dc:creator>' for a in authors) + '<dc:language>en</dc:language><dc:date>' + str(year) + '</dc:date><dc:rights>' + license_url + '</dc:rights><meta property="dcterms:modified">2026-11-26T00:00:00Z</meta></metadata><manifest>' + manifest + '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/><item id="credit" href="attribution.xhtml" media-type="application/xhtml+xml"/></manifest><spine>' + spine + '<itemref idref="credit"/></spine></package>'
    buffer=io.BytesIO()
    with zipfile.ZipFile(buffer,'w') as archive:
        for name,value in assets.items():
            info=zipfile.ZipInfo(name,(2026,11,26,0,0,0));info.compress_type=zipfile.ZIP_STORED if name=='mimetype' else zipfile.ZIP_DEFLATED
            archive.writestr(info,value.encode())
    content=buffer.getvalue();filename=slug+'-'+sha(content)+'.epub';immutable(FILES/filename,content)
    return {'externalId':'craphound-'+slug,'title':title,'authors':[{'name':a} for a in authors], 'languageCode':'en','publicationYear':year,'sourceUrl':page_url,
        'description':'', 'genres':[{'slug':'contemporary-literature','name':'Заманауи әдебиет','nameRu':'Современная литература','nameEn':'Contemporary literature'},{'slug':'science-fiction','name':'Ғылыми фантастика','nameRu':'Научная фантастика','nameEn':'Science fiction'}],
        'rights':{'status':'AUTHORIZED','license':license_id.upper()+'; author-hosted complete text. Noncommercial redistribution only. No publisher cover art.', 'licenseUrl':license_url,'jurisdiction':'Worldwide Creative Commons license; noncommercial use only; underlying copyright retained','evidenceUrl':page_url,'checkedAt':NOW,'notes':'Exact author-hosted edition license retained. Free library has no ads, sales or paid reading. Any future commercial deployment requires separate permission or withdrawal of NC files. No DRM; original attribution and license retained. Technical markup conversion only; per-spine normalized literary text equality verified.'},
        'files':[{'format':'EPUB','url':source_url,'sha256':sha(content),'mimeType':'application/epub+zip','contentFile':'modern/'+filename}],
        'rawMetadata':{'recordLevel':'edition','sourceDisplayName':'Cory Doctorow — official author downloads','workType':'novel','contemporary':{'verified':True,'originalPublicationYear':year,'evidenceUrl':page_url},'officialAccessLinksVerified':True,'officialAccessLinks':[{'kind':'READ','url':page_url,'label':'Official author download'}],'fullBookValidation':validation}}

if __name__ == '__main__':
    import sys
    sys.stdout.reconfigure(encoding='utf8')
    records, rejected = [], []
    for spec in BOOKS:
        try:
            record=prepare(spec);records.append(record);print('Prepared',record['title'],flush=True)
        except Exception as error:
            rejected.append({'title':spec[1],'reason':str(error)});print('Held',spec[1],str(error),flush=True)
    manifest={'version':1,'provider':'OPEN_LICENSED','generatedAt':NOW,'metadataLicense':'Factual author/title/year statements; original book texts under individually recorded Creative Commons licenses. No publisher cover art.','records':records}
    encoded=(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n').encode();target=SNAPS/(sha(encoded)+'.json');immutable(target,encoded)
    report={'manifest':target.relative_to(ROOT).as_posix(),'preparedBooks':len(records),'language':'en','fullyReadableBeforeBrowserVerification':0,'rejected':rejected,'sources':[{ 'title':r['title'],'url':r['sourceUrl'],'license':r['rights']['licenseUrl']} for r in records]}
    (ROOT/'docs/MODERN_BOOKS_ACQUISITION.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(report,ensure_ascii=False))
