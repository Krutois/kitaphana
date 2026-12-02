"""Prepare a bounded batch of exact author-licensed English editions.

Uses the existing manifest importer and browser-proof workflow. Literary text is
never generated: each source spine's normalized text must survive unchanged.
Artwork and fonts are excluded; the existing typographic covers are used.
All licences in this batch restrict distribution to noncommercial use.
"""
import datetime
import hashlib
import html
import io
import json
import pathlib
import posixpath
import re
import subprocess
import urllib.parse
import zipfile
from lxml import etree, html as LH

ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local/import-cache/modern-next'
FILES = ROOT / 'data/sources/files/modern-next'
SNAPS = ROOT / 'data/sources/snapshots/modern-next'
NOW = datetime.datetime.now(datetime.timezone.utc).isoformat()
SPECS = [
    dict(slug='postsingular', title='Postsingular', author='Rudy Rucker', year=2007,
         page='https://www.rudyrucker.com/postsingular/cc_downloads/',
         download='https://www.rudyrucker.com/postsingular/cc_downloads/postsingular_rudy_rucker_2021.epub',
         original=CACHE / 'postsingular.epub', license='CC BY-NC-ND (author terms; version unspecified)',
         licensePattern=r'Attribution.NonCommercial.No Derivative',
         first='OEBPS/Text/postsingular_split_005.htm', last='OEBPS/Text/postsingular_split_008.htm',
         ending='Perhaps the neighbors would be visiting soon.', workType='novel'),
    dict(slug='someone', title='Someone Comes to Town, Someone Leaves Town', author='Cory Doctorow', year=2005,
         page='https://craphound.com/someone/download/', original=ROOT / '.local/import-cache/modern/someone.epub',
         license='by-nc-nd/2.0', licensePattern=r'Attribution-NonCommercial-NoDerivs 2.0',
         first='OEBPS/section3.html', last='OEBPS/section124.html', workType='novel'),
    dict(slug='est', title='Eastern Standard Tribe', author='Cory Doctorow', year=2004,
         page='https://craphound.com/est/download/', original=ROOT / '.local/import-cache/modern/est.epub',
         license='by-nd-nc/1.0', licensePattern=r'creativecommons.org/licenses/by-nd-nc/1.0',
         first='OPS/Cory_Doctorow_-_Eastern_Standard_Tribe.html',
         last='OPS/Cory_Doctorow_-_Eastern_Standard_Tribe.html',
         ending='"Oh, I know," I say, and dial up some music on the car stereo.', workType='novel'),
    dict(slug='walh', title='With a Little Help', author='Cory Doctorow', year=2010,
         page='https://craphound.com/walh/e-book/browse-all-versions/',
         download='https://craphound.com/walh/Cory_Doctorow_-_With_a_Little_Help.epub',
         original=CACHE / 'walh.epub', license='by-nc-sa/3.0',
         licensePattern=r'Attribution-NonCommercial-ShareAlike 3.0',
         first='OPS/_1.xhtml', firstPrefix="Lawrence's cubicle", last='OPS/_12.xhtml', ending='Maybe.', workType='short-story-collection'),
    dict(slug='content', title='CONTENT: Selected Essays on Technology, Creativity, Copyright and the Future of the Future', author='Cory Doctorow', year=2008,
         sourceCreator='Doctorow, Cory', page='https://craphound.com/content/download/',
         download='https://craphound.com/content/Cory_Doctorow_-_Content.epub', original=CACHE / 'content.epub',
         license='by-nc-sa/3.0/us', licensePattern=r'creativecommons.org/licenses/by-nc-sa/3.0/us',
         first='OPS/main5.xml', last='OPS/main32.xml', workType='nonfiction',
         exclude=['OPS/similar.xml','OPS/feedbooks.xml']),
    dict(slug='context', title='Context: Further Selected Essays on Productivity, Creativity, Parenting, and Politics in the 21st Century', author='Cory Doctorow', year=2011,
         page='https://craphound.com/context/download/',
         download='https://craphound.com/context/Cory_Doctorow_-_Context.epub', original=CACHE / 'context.epub',
         license='by-nc-sa/3.0', licensePattern=r'Attribution-NonCommercial-ShareAlike 3.0',
         first='Cory_Doctorow_-_Context_split_006.xhtml', last='Cory_Doctorow_-_Context_split_049.xhtml', workType='nonfiction'),
]


def sha(data): return hashlib.sha256(data).hexdigest()
def norm(text): return re.sub(r'\s+', ' ', text).strip()
def local(e): return etree.QName(e).localname if isinstance(e.tag, str) else ''
def fetch(url, path):
    if not path.exists():
        temporary = path.with_suffix(path.suffix + '.partial')
        subprocess.run(['curl.exe', '-L', '--fail', '--silent', '--show-error', '--max-time', '40', url, '-o', str(temporary)], check=True)
        temporary.replace(path)
    return path.read_bytes()


def immutable(path, data):
    if path.exists() and path.read_bytes() != data: raise ValueError('Immutable collision: ' + str(path))
    if not path.exists(): path.write_bytes(data)


def prepare(spec):
    slug = spec['slug']
    page_path = CACHE / (slug + '.html')
    if not page_path.exists() and slug in ('est', 'someone'):
        page = (ROOT / '.local/import-cache/modern' / (slug + '.html')).read_bytes()
        immutable(page_path, page)
    else: page = fetch(spec['page'], page_path)
    download = spec.get('download')
    if not download:
        links = [urllib.parse.urljoin(spec['page'], html.unescape(s)).replace('http:', 'https:', 1)
                 for s in re.findall(r'href=["\']([^"\']+)', page.decode('utf8')) if s.endswith('.epub')]
        download = next(link for link in links if urllib.parse.urlparse(link).hostname == 'craphound.com')
    original = fetch(download, spec['original'])
    documents, index_by_path, preserved, toc = [], {}, [], []
    with zipfile.ZipFile(io.BytesIO(original)) as archive:
        container = etree.fromstring(archive.read('META-INF/container.xml'))
        package_path = next(e.get('full-path') for e in container.iter() if local(e) == 'rootfile')
        package = etree.fromstring(archive.read(package_path))
        items = {e.get('id'): e for e in package.iter() if local(e) == 'item'}
        creators = [norm(''.join(e.itertext())) for e in package.iter() if local(e) == 'creator' and norm(''.join(e.itertext()))]
        titles = [''.join(e.itertext()) for e in package.iter() if local(e) == 'title']
        # The official WALH EPUB has an empty dc:creator, but its original NCX
        # names the author. Require that exact independent package field.
        if not creators and slug == 'walh':
            original_ncx = next(e.get('href') for e in items.values() if e.get('media-type') == 'application/x-dtbncx+xml')
            ncx_name = posixpath.normpath(posixpath.join(posixpath.dirname(package_path), original_ncx))
            ncx_metadata = etree.fromstring(archive.read(ncx_name))
            creators = [norm(''.join(e.itertext())) for e in ncx_metadata.findall('{*}docAuthor/{*}text')]
        if spec.get('sourceCreator',spec['author']) not in creators or not any(t.casefold() == spec['title'].casefold() for t in titles):
            raise ValueError('Exact author/title OPF mismatch')
        def resolve(href): return posixpath.normpath(posixpath.join(posixpath.dirname(package_path), urllib.parse.unquote(href)))
        spine = [resolve(items[e.get('idref')].get('href')) for e in package.iter() if local(e) == 'itemref']
        combined = '\n'.join(archive.read(path).decode('utf8') for path in spine)
        if not re.search(spec['licensePattern'], combined, re.I): raise ValueError('Exact source licence missing')
        allowed = set('div p span em strong b i u small h1 h2 h3 h4 h5 h6 blockquote section article ul ol li dl dt dd table thead tbody tr td th sup sub a br hr pre code'.split())
        for path in spine:
            # The converter's unrelated advertising catalog is outside the work.
            if path in spec.get('exclude',[]): continue
            source = archive.read(path)
            parsed = LH.document_fromstring(source, parser=LH.HTMLParser(encoding='utf-8'))
            body = parsed.find('body')
            if body is None: raise ValueError('Source body missing')
            if body.xpath('.//script|.//iframe|.//object|.//form'): raise ValueError('Active source requires manual review')
            for element in list(body.xpath('.//style|.//img|.//svg')): element.drop_tree()
            before = norm(body.text_content())
            if not before: continue
            clean = etree.Element('div'); clean.text = body.text
            def clone(node):
                tag = local(node).lower()
                if not tag: return None
                element = etree.Element(tag if tag in allowed else 'span')
                element.text, element.tail = node.text, node.tail
                if node.get('id'): element.set('id', node.get('id'))
                if tag == 'a' and node.get('href'):
                    href = node.get('href')
                    if href.startswith(('https://', 'http://')): element.set('href', href.replace('http:', 'https:', 1))
                for child in node:
                    converted = clone(child)
                    if converted is not None: element.append(converted)
                return element
            for node in body:
                converted = clone(node)
                if converted is not None: clean.append(converted)
            if before != norm(''.join(clean.itertext())): raise ValueError('Source literary text changed')
            i = len(documents); index_by_path[path] = i
            for j, element in enumerate(clean.iter()):
                if local(element) in ('p', 'div') and not element.get('id'): element.set('id', f'node-{j}')
            documents.append(clean)
            preserved.append(dict(sourcePath=path, sourceSha256=sha(source), normalizedTextSha256=sha(before.encode()), characters=len(before)))
        ncx_path = next(resolve(e.get('href')) for e in items.values() if e.get('media-type') == 'application/x-dtbncx+xml')
        ncx = etree.fromstring(archive.read(ncx_path), parser=etree.XMLParser(resolve_entities=False, no_network=True))
        for point in ncx.iter():
            if local(point) != 'navPoint': continue
            label = point.find('{*}navLabel/{*}text'); target = point.find('{*}content')
            if label is None or target is None: continue
            parsed = urllib.parse.urlsplit(target.get('src')); source_path = posixpath.normpath(posixpath.join(posixpath.dirname(ncx_path), parsed.path))
            if source_path in index_by_path:
                href = f'part-{index_by_path[source_path]}.xhtml' + ('#' + parsed.fragment if parsed.fragment else '')
                toc.append(dict(title=norm(''.join(label.itertext())), href=href, sourcePath=source_path))
    if sum(p['characters'] for p in preserved) < 100000: raise ValueError('Not a complete full-length work')

    def paragraphs(path):
        return [e for e in documents[index_by_path[path]].iter() if local(e) == 'p' or (local(e) == 'div' and not list(e))]
    first_ps = paragraphs(spec['first']); last_ps = paragraphs(spec['last'])
    if slug == 'est':
        start = next(i for i,e in enumerate(first_ps) if norm(''.join(e.itertext())) == '1.')
        first = next(e for e in first_ps[start+1:] if len(norm(''.join(e.itertext()))) > 70)
        # This source edition supplies chapter numbers as paragraphs, not headings.
        toc = []
        for e in first_ps[start:]:
            title = norm(''.join(e.itertext()))
            if re.fullmatch(r'\d+\.', title): toc.append(dict(title=title, href=f'part-{index_by_path[spec["first"]]}.xhtml#{e.get("id")}'))
    elif spec.get('firstPrefix'):
        first = next(e for e in first_ps if norm(''.join(e.itertext())).startswith(spec['firstPrefix']))
    else: first = next(e for e in first_ps if len(norm(''.join(e.itertext()))) > 90)
    if spec.get('ending'):
        ending = next(e for e in reversed(last_ps) if norm(''.join(e.itertext())) == spec['ending'])
    else: ending = next(e for e in reversed(last_ps) if len(norm(''.join(e.itertext()))) > 20)
    ending_text = norm(''.join(ending.itertext()))
    if len(ending_text) < 16:
        # A real final one-word sentence is retained. Its browser anchor includes
        # the preceding literary paragraph, so verification cannot match a
        # generic short word elsewhere in the document.
        previous = last_ps[last_ps.index(ending)-1]
        ending_text = norm(''.join(previous.itertext())) + ' ' + ending_text
        ending = previous
    def landmark(element, path):
        text = norm(''.join(element.itertext()))
        return dict(title=text[:95], href=f'part-{index_by_path[path]}.xhtml#{element.get("id")}', firstText=text[:90])
    beginning = landmark(first, spec['first']); end = landmark(ending, spec['last'])
    # Incipits are explicit reading landmarks, never invented chapter names.
    toc.append(beginning); toc.append(end)
    content_toc = [c for c in toc if index_by_path.get(c.get('sourcePath'), index_by_path[spec['first']]) >= index_by_path[spec['first']]]
    middle = content_toc[len(content_toc)//2]
    validation = dict(status='SOURCE_VERIFIED', complete=True, workType=spec['workType'], textLanguage='en',
        sourceEdition='Exact author-hosted Creative Commons EPUB; faithful inert reflow; literary text unchanged; artwork/fonts excluded',
        firstChapter={k:beginning[k] for k in ('title','href')}, anotherChapter={k:middle[k] for k in ('title','href')},
        lastLiteraryChapter={k:end[k] for k in ('title','href')}, firstTextAnchor=beginning['firstText'], endingTextAnchor=ending_text[-90:],
        chapters=[{k:c[k] for k in ('title','href')} for c in toc], chapterCount=len(toc)-2,
        sourceEpubSha256=sha(original), sourceDownloadUrl=download, sourcePageSha256=sha(page),
        preservedSourceSpine=preserved, completeNormalizedTextCharacters=sum(p['characters'] for p in preserved), checkedAt=NOW,
        originalCreatorRoles={'authors':creators, 'translators':[]},
        boundaryReview='First literary source paragraph and final prose before afterword/advertisement; exact source incipits are additional navigation landmarks.')
    license_url=('https://creativecommons.org/licenses/' + spec['license'] + '/') if '/' in spec['license'] else spec['page']
    def xhtml(title, body):
        return '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>' + html.escape(title) + '</title><link rel="stylesheet" href="book.css"/></head><body>' + body + '</body></html>'
    assets={'mimetype':'application/epub+zip', 'META-INF/container.xml':'<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        'EPUB/book.css':'body{font-family:Georgia,serif;line-height:1.65}p{margin:.7em 0}h1,h2,h3{line-height:1.3}pre{white-space:pre-wrap}'}
    for i,doc in enumerate(documents): assets[f'EPUB/part-{i}.xhtml']=xhtml(spec['title'], etree.tostring(doc,encoding='unicode'))
    attribution='<h1>Source and license</h1><p>'+html.escape(spec['title']+' by '+spec['author'])+'</p><p><a href="'+license_url+'">'+spec['license'].upper()+'</a>. Noncommercial distribution only. Original copyright notices and attribution retained. Literary text unchanged; technical format conversion by KITAPHANA. No endorsement implied. Artwork and fonts excluded.</p><p><a href="'+spec['page']+'">Author permission</a>; <a href="'+download+'">Original edition</a>. Original SHA-256: '+sha(original)+'.</p>'
    assets['EPUB/attribution.xhtml']=xhtml('Source and license',attribution)
    assets['EPUB/nav.xhtml']=xhtml('Contents','<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Contents</h1><ol>'+''.join('<li><a href="'+html.escape(c['href'],quote=True)+'">'+html.escape(c['title'])+'</a></li>' for c in toc)+'</ol></nav>')
    assets['EPUB/package.opf']='<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:kitaphana:modern-next:'+slug+':'+sha(original)[:20]+'</dc:identifier><dc:title>'+html.escape(spec['title'])+'</dc:title><dc:creator>'+spec['author']+'</dc:creator><dc:language>en</dc:language><dc:date>'+str(spec['year'])+'</dc:date><dc:rights>'+license_url+'</dc:rights><meta property="dcterms:modified">2026-12-01T00:00:00Z</meta></metadata><manifest>'+''.join(f'<item id="p{i}" href="part-{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(len(documents)))+'<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/><item id="credit" href="attribution.xhtml" media-type="application/xhtml+xml"/></manifest><spine>'+''.join(f'<itemref idref="p{i}"/>' for i in range(len(documents)))+'<itemref idref="credit"/></spine></package>'
    buffer=io.BytesIO()
    with zipfile.ZipFile(buffer,'w') as archive:
        for name,value in assets.items():
            entry=zipfile.ZipInfo(name,(2026,12,1,0,0,0)); entry.compress_type=zipfile.ZIP_STORED if name=='mimetype' else zipfile.ZIP_DEFLATED
            archive.writestr(entry,value.encode('utf8'))
    content=buffer.getvalue(); filename=slug+'-'+sha(content)+'.epub'; immutable(FILES/filename,content)
    return dict(externalId=('craphound-' if spec['author']=='Cory Doctorow' else 'rucker-')+slug, title=spec['title'], authors=[{'name':spec['author']}], languageCode='en', publicationYear=spec['year'], sourceUrl=spec['page'], description='',
        genres=[{'slug':'contemporary-literature','name':'Заманауи әдебиет','nameRu':'Современная литература','nameEn':'Contemporary literature'},
                ({'slug':'nonfiction','name':'Танымдық әдебиет','nameRu':'Познавательная литература','nameEn':'Nonfiction'} if spec['workType']=='nonfiction' else
                 {'slug':'science-fiction','name':'Ғылыми фантастика','nameRu':'Научная фантастика','nameEn':'Science fiction'})],
        rights=dict(status='AUTHORIZED',license=spec['license'].upper()+'; author-hosted complete text, noncommercial distribution only.',licenseUrl=license_url,jurisdiction='Worldwide Creative Commons license; noncommercial use only',evidenceUrl=spec['page'],checkedAt=NOW,notes='Free noncommercial library use only; separate permission required before commercial use. No DRM. Original attribution retained; no literary changes; exact per-spine text hashes recorded. Cover artwork excluded.'),
        files=[dict(format='EPUB',url=download,sha256=sha(content),mimeType='application/epub+zip',contentFile='modern-next/'+filename)],
        rawMetadata=dict(recordLevel='edition',sourceDisplayName=spec['author']+' — official author downloads',workType=spec['workType'],contemporary=dict(verified=True,originalPublicationYear=spec['year'],evidenceUrl=spec['page']),officialAccessLinksVerified=True,officialAccessLinks=[dict(kind='READ',url=spec['page'],label='Official author download')],fullBookValidation=validation))


def main():
    for folder in (CACHE,FILES,SNAPS): folder.mkdir(parents=True,exist_ok=True)
    records=[]; rejected=[]
    for spec in SPECS:
        try:
            record=prepare(spec); records.append(record); print('Prepared',spec['title'],flush=True)
        except Exception as error:
            rejected.append(dict(title=spec['title'],reason=str(error))); print('Held',spec['title'],str(error),flush=True)
    manifest=dict(version=1,provider='OPEN_LICENSED',generatedAt=NOW,metadataLicense='Factual author/title/year metadata; full text licensed individually by authors under Creative Commons. Artwork/fonts excluded.',records=records)
    encoded=(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n').encode('utf8'); path=SNAPS/(sha(encoded)+'.json'); immutable(path,encoded)
    report=dict(manifest=path.relative_to(ROOT).as_posix(),preparedBooks=len(records),fullyReadableBeforeBrowserVerification=0,realCoverArt=0,rejected=rejected,checkedAt=NOW)
    (ROOT/'docs/LICENSED_NEXT_ACQUISITION.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(report,ensure_ascii=False),flush=True)


if __name__=='__main__': main()
