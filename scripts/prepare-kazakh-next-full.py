"""Prepare two revision-pinned Kazakh collections without database writes.

The original literary text is never generated. Poetry uses the existing
collection compiler and identity rules; anonymous folklore stays explicitly
attributed to oral tradition, without a made-up personal author or print edition.
"""
import copy
import datetime
import hashlib
import html
import io
import json
import pathlib
import re
import subprocess
import urllib.parse
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local/import-cache/kazakh-next-full'
FILES = ROOT / 'data/sources/files/kazakh-next-full'
SNAPS = ROOT / 'data/sources/snapshots/kazakh-next-full'
LICENSE = 'https://creativecommons.org/licenses/by-sa/4.0/'
TERMS = 'https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use'
LAW = 'https://adilet.zan.kz/eng/docs/Z960000006_'
AUTHOR_EVIDENCE = 'https://e-history.kz/kz/prominent-figures/show/12566'
NOW = datetime.datetime.now(datetime.timezone.utc).isoformat()
TALES = [110288, 110416, 110410]
POEMS = [290172, 290173, 290176, 290178, 290181, 290182]


def sha(data): return hashlib.sha256(data).hexdigest()
def normalized(value): return re.sub(r'\s+', ' ', value).strip()


def immutable(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_bytes() != data:
        raise ValueError('Immutable source collision: ' + str(path))
    if not path.exists(): path.write_bytes(data)


def snapshot(value):
    data = (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8')
    path = SNAPS / (sha(data) + '.json')
    immutable(path, data)
    return path.relative_to(ROOT).as_posix(), sha(data)


def api(params, name):
    url = 'https://wikisource.org/w/api.php?' + urllib.parse.urlencode({**params, 'format': 'json', 'formatversion': 2, 'maxlag': 5})
    target = CACHE / name
    if not target.exists():
        temporary = target.with_suffix('.partial')
        subprocess.run(['curl.exe', '--fail', '--silent', '--show-error', '--max-time', '40', url, '-o', str(temporary)], check=True)
        result = json.loads(temporary.read_text(encoding='utf8'))
        if 'error' in result: raise ValueError(result['error'])
        temporary.replace(target)
    return json.loads(target.read_text(encoding='utf8')), target


def xhtml(title, body):
    return '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="kk" xml:lang="kk"><head><title>' + html.escape(title) + '</title><link rel="stylesheet" href="book.css"/></head><body>' + body + '</body></html>'


def epub(title, author, sections, notice, identifier):
    assets = {'mimetype': 'application/epub+zip',
        'META-INF/container.xml': '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        'EPUB/book.css': 'body{font-family:Georgia,"Times New Roman",serif;line-height:1.65}h1{text-align:center;line-height:1.3}p{margin:0 0 .8em}a{overflow-wrap:anywhere}.stanza{text-indent:0;break-inside:avoid}'}
    for section in sections:
        paragraphs = section['text'].split('\n\n')
        body = '<h1>' + html.escape(section['title']) + '</h1><section id="work-source">\n'
        body += '\n'.join('<p>' + html.escape(p).replace('\n', '<br/>\n') + '</p>' for p in paragraphs) + '\n</section>'
        assets['EPUB/' + section['href']] = xhtml(section['title'], body)
    assets['EPUB/license.xhtml'] = xhtml('Дереккөз және құқықтар', notice)
    assets['EPUB/nav.xhtml'] = xhtml('Мазмұны', '<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>Мазмұны</h1><ol>' + ''.join('<li><a href="' + s['href'] + '">' + html.escape(s['title']) + '</a></li>' for s in sections) + '<li><a href="license.xhtml">Дереккөз және құқықтар</a></li></ol></nav>')
    assets['EPUB/package.opf'] = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:kitaphana:' + identifier + '</dc:identifier><dc:title>' + html.escape(title) + '</dc:title><dc:creator>' + html.escape(author) + '</dc:creator><dc:language>kk</dc:language><dc:rights>' + LICENSE + '</dc:rights><meta property="dcterms:modified">2026-12-01T00:00:00Z</meta></metadata><manifest>' + ''.join(f'<item id="p{i}" href="{s["href"]}" media-type="application/xhtml+xml"/>' for i,s in enumerate(sections)) + '<item id="license" href="license.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/></manifest><spine>' + ''.join(f'<itemref idref="p{i}"/>' for i in range(len(sections))) + '<itemref idref="license"/></spine></package>'
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w') as archive:
        for name, content in assets.items():
            entry = zipfile.ZipInfo(name, (2026, 12, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_STORED if name == 'mimetype' else zipfile.ZIP_DEFLATED
            archive.writestr(entry, content.encode('utf8'))
    data = buffer.getvalue(); filename = identifier + '-' + sha(data) + '.epub'
    immutable(FILES / filename, data)
    return dict(format='EPUB', url=sections[0]['sourceUrl'], sha256=sha(data), mimeType='application/epub+zip', contentFile='kazakh-next-full/' + filename)


def source_section(page, text):
    rev = page['revisions'][0]['revid']
    path = FILES / (str(page['pageid']) + '-' + sha(text.encode('utf8')) + '.txt')
    immutable(path, text.encode('utf8'))
    return dict(title=page['title'], pageId=page['pageid'], revisionId=rev,
                sourceUrl='https://wikisource.org/w/index.php?oldid=' + str(rev),
                contributorHistoryUrl='https://wikisource.org/w/index.php?' + urllib.parse.urlencode({'title': page['title'], 'action': 'history'}),
                sourceTextFile=path.relative_to(ROOT).as_posix(), sourceTextSha256=sha(text.encode('utf8')),
                text=text, href=f'work-{page["pageid"]}.xhtml')


def source_notice(sections):
    return '<ol>' + ''.join('<li>' + html.escape(s['title']) + '. <a href="' + s['sourceUrl'] + '">Wikisource revision ' + str(s['revisionId']) + '</a>; <a href="' + html.escape(s['contributorHistoryUrl'], quote=True) + '">Contributor history</a>. Original UTF-8 text SHA-256: ' + s['sourceTextSha256'] + '.</li>' for s in sections) + '</ol>'


def genres(poetry=False):
    return [dict(slug='kazakh-literature', name='Қазақ әдебиеті', nameRu='Казахская литература', nameEn='Kazakh literature'),
            dict(slug='poetry' if poetry else 'kazakh-children', name='Поэзия' if poetry else 'Балалар әдебиеті', nameRu='Поэзия' if poetry else 'Детская литература', nameEn='Poetry' if poetry else 'Children’s literature')]


def rights(evidence, notes):
    return dict(status='AUTHORIZED', license='CC BY-SA 4.0 for the exact Wikisource transcription; attribution and faithful format-adaptation notice retained.', licenseUrl=LICENSE,
                jurisdiction='Kazakhstan; exact licensed source transcriptions; no worldwide public-domain assertion', evidenceUrl=evidence, checkedAt=NOW,
                notes=notes + ' Contributor histories and immutable source revisions retained. No modern printed edition, illustrations, website layout or external literary text copied. ' + TERMS)


def build_folklore(pages, source_file):
    sections = []
    for page_id in TALES:
        page = pages[page_id]; raw = page['revisions'][0]['slots']['main']['content']
        if not raw.startswith("''Қазақ халық ертегілері''"): raise ValueError('Anonymous folklore source attribution missing')
        text = re.sub(r"^''Қазақ халық ертегілері''", '', raw)
        text = re.sub(r'\[\[Category:[^\]]+\]\]', '', text)
        text = re.sub(r'</?poem>', '', text).strip()
        text = re.sub(r'<br\s*/?>[ \t]*\r?\n', '\n', text, flags=re.I)
        text = re.sub(r'<br\s*/?>', '\n', text, flags=re.I)
        if re.search(r'\[\[|{{|<|>|\[https?:', text): raise ValueError('Unreviewed folklore markup')
        if re.search(r'үзінді|жалғасы бар', text, re.I): raise ValueError('Incomplete folklore source')
        if len(text) < 5000: raise ValueError('Not a substantive full tale')
        sections.append(source_section(page, text))
    title, author = 'Қазақ халық ертегілері', 'Қазақ халық ауыз әдебиеті'
    notice = '<h1>Дереккөз және құқықтар</h1><p>Қазақ халық ертегілері. Қазақ халық ауыз әдебиеті; Wikisource contributors. Three complete source transcriptions selected by KITAPHANA. No personal author or published print edition is asserted.</p><p>These exact openly licensed Wikisource transcriptions identify their source tradition as «Қазақ халық ертегілері», without naming a modern reteller or claiming a particular print edition. Reuse relies on the site’s <a href="' + LICENSE + '">CC BY-SA 4.0</a> publication and revision/contributor attribution; it does not assert that arbitrary modern adaptations or editions of traditional tales are public domain. Literary text is unchanged; technical reflow and selection by KITAPHANA.</p>' + source_notice(sections)
    file = epub(title, author, sections, notice, 'kazakh-folktales-wikisource-v1')
    anchors = [dict(title=s['title'], href=s['href'], firstText=normalized(s['text'])[:90]) for s in sections]
    validation = dict(status='SOURCE_VERIFIED', workType='short-story-collection', complete=True, completenessScope='defined-curated-selection', textLanguage='kk', sourceEdition='KITAPHANA selection of three complete revision-pinned Wikisource anonymous Kazakh folk tales; not a claimed print edition or complete folklore corpus',
                      chapters=anchors, chapterCount=len(sections), firstChapter={k:anchors[0][k] for k in ('title','href')}, anotherChapter={k:anchors[1][k] for k in ('title','href')}, lastLiteraryChapter={k:anchors[-1][k] for k in ('title','href')}, firstTextAnchor=anchors[0]['firstText'], endingTextAnchor=normalized(sections[-1]['text'])[-90:], checkedAt=NOW)
    return dict(externalId='kazakh-folktales-wikisource-selection-v1', canonicalKey='edition:kitaphana:kazakh-folktales:wikisource:v1', title=title, authors=[dict(name=author)], sourceUrl=sections[0]['sourceUrl'], languageCode='kk', publicationYear=None,
                description='Ер Төстік, Алып қара құс – Самұрық, Алты жасар Алпамыс: Wikisource дереккөздерінен алынған үш толық халық ертегісінің электрондық таңдауы. Белгілі баспа басылымы немесе барлық ертегілер жинағы ретінде ұсынылмайды.', genres=genres(),
                rights=rights(sections[0]['sourceUrl'], 'Anonymous oral-tradition attribution is explicit in all three exact source revisions. Rights basis: CC BY-SA for these exact published transcriptions, not an unsupported blanket public-domain assertion for modern retellings.'), files=[file],
                rawMetadata=dict(recordLevel='edition',workType='short-story-collection',authorKind='anonymous-oral-tradition',sourceDisplayName='Wikisource — қазақ халық ертегілері',sourceApiFile=source_file,sourceSelection=[{k:v for k,v in s.items() if k!='text'} for s in sections],fullBookValidation=validation))


def prepare_poems(pages, source_file):
    records=[]
    for page_id in POEMS:
        page=pages[page_id];raw=page['revisions'][0]['slots']['main']['content']
        if not re.search(r'\|\s*author\s*=\s*Шортанбай Қанайұлы\s*\n',raw): raise ValueError('Poem author mismatch')
        translator = re.search(r'\|[ \t]*translator[ \t]*=[ \t]*([^\r\n]*)', raw)
        if not translator or translator.group(1).strip(): raise ValueError('Translation source is outside this original-language selection')
        blocks=re.findall(r'<poem>(.*?)</poem>',raw,re.S)
        if len(blocks)!=1:raise ValueError('Expected exactly one complete source poem block')
        text=blocks[0].strip('\r\n')
        if re.search(r'\[\[|{{|<|>|\[https?:|үзінді|Тар заманнан',text,re.I):raise ValueError('Extract/markup requires separate review')
        section=source_section(page,text)
        notice='<h1>Дереккөз және құқықтар</h1><p>Шортанбай Қанайұлы (died 1881). Underlying original poem public domain in Kazakhstan under the ordinary life plus 70-year term; no translation or modern commentary reproduced. Author/date evidence: <a href="'+AUTHOR_EVIDENCE+'">Қазақстан тарихы</a>. <a href="'+LICENSE+'">CC BY-SA 4.0</a> for the exact source transcription. Format adaptation only; original lines and stanzas retained.</p>'+source_notice([section])
        file=epub(page['title'],'Шортанбай Қанайұлы',[section],notice,'shortanbay-source-'+str(page_id))
        lines=[line for line in text.splitlines() if line.strip()]
        records.append(dict(externalId='ws-'+str(page_id),canonicalKey='edition:wikisource:'+str(page_id),title=page['title'],authors=[dict(name='Шортанбай Қанайұлы',deathYear=1881)],sourceUrl=section['sourceUrl'],languageCode='kk',publicationYear=None,description='',genres=genres(True),
            rights=rights(section['sourceUrl'],'Original poem, author died 1881, ordinary Kazakhstan life+70 expired; author/death evidence '+AUTHOR_EVIDENCE+'. No repressed/rehabilitated-author extension or translation asserted.'),files=[file],
            rawMetadata=dict(recordLevel='poem',workType='poem',sourcePageId=page_id,sourceRevisionId=section['revisionId'],sourceApiFile=source_file,sourceTextFile=section['sourceTextFile'],sourceTextSha256=section['sourceTextSha256'],sourceFirstLine=lines[0],sourceLastLine=lines[-1],sourceLineCount=len(lines),sourceStanzaCount=len(re.split(r'\r?\n[\t ]*\r?\n',text)),sourcePoemBlocks=1,originalFormat='MediaWiki poem/plain text',derivedFormat='EPUB',contributorHistoryUrl=section['contributorHistoryUrl'],originalLanguage='kk',licenseUrl=LICENSE,adaptation='Faithful format conversion; original complete text, lines and stanzas preserved.')))
    evidence=dict(version=1,provider='KAZAKH_VERIFIED',generatedAt=NOW,metadataLicense='Factual attribution; original Shortanbay Kazakh poems public domain in Kazakhstan; exact Wikisource transcriptions CC BY-SA 4.0.',records=records)
    path,checksum=snapshot(evidence)
    importing=copy.deepcopy(evidence)
    for record in importing['records']:record['rawMetadata']['poetryAuthorshipEvidence']=dict(manifestFile=path,manifestSha256=checksum)
    path,_=snapshot(importing)
    compiled_path=CACHE/'shortanbay-compiled-record.json'
    # The existing compiler performs source-author attestation and normalized
    # identity checks and writes only immutable EPUB files. The DB is read only.
    js="""import 'dotenv/config'; import {readFile,writeFile} from 'node:fs/promises'; import {compilePoetryCollection} from './src/lib/imports/poetry'; import {db} from './src/lib/db'; (async()=>{try {const manifest=JSON.parse(await readFile(process.argv[1],'utf8')); const prepared=await compilePoetryCollection(manifest,manifest.records,undefined); await writeFile(process.argv[2],JSON.stringify(prepared.record,null,2)+'\\n'); console.log(JSON.stringify({poetryCollection:prepared.record.externalId,poems:prepared.collection.poems.length}));}finally{await db.$disconnect();}})().catch(error=>{console.error(error.message);process.exitCode=1});"""
    subprocess.run(['npx.cmd','tsx','--eval',js,path,compiled_path.relative_to(ROOT).as_posix()],cwd=ROOT,check=True)
    record=json.loads(compiled_path.read_text(encoding='utf8'))
    poems=record['rawMetadata']['poetryCollection']['poems']
    def chapter(poem):return dict(title=poem['title'],href=poem['href'],firstText=next(line for line in poem['originalText'].splitlines() if line.strip()))
    chapters=[chapter(p) for p in poems]
    validation=record['rawMetadata']['fullBookValidation']
    validation.update(chapters=chapters,chapterCount=len(poems),firstChapter={k:chapters[0][k] for k in ('title','href')},anotherChapter={k:chapters[len(poems)//2][k] for k in ('title','href')},lastLiteraryChapter={k:chapters[-1][k] for k in ('title','href')},firstTextAnchor=chapters[0]['firstText'],endingTextAnchor=next(line for line in reversed(poems[-1]['originalText'].splitlines()) if line.strip()),checkedAt=NOW)
    record['rawMetadata']['sourceDisplayName']='Wikisource — Шортанбай Қанайұлы'
    return record,path


def main():
    for folder in (CACHE,FILES,SNAPS):folder.mkdir(parents=True,exist_ok=True)
    data,source=api(dict(action='query',pageids='110288|110416|110410|290179|290172|290180|290183|290184|290182|290177|290173|290176|290170|290181|290174|290178|290175',prop='revisions|categories',rvprop='ids|content',rvslots='main',cllimit=500),'wikisource-candidates.json')
    rights_info,rights_file=api(dict(action='query',meta='siteinfo',siprop='rightsinfo'),'rightsinfo.json')
    if rights_info['query']['rightsinfo']['url']!=LICENSE:raise ValueError('Source publication license mismatch')
    pages={p['pageid']:p for p in data['query']['pages']}
    source_file=source.relative_to(ROOT).as_posix()
    folklore=build_folklore(pages,source_file)
    poetry,poem_manifest=prepare_poems(pages,source_file)
    manifest=dict(version=1,provider='KAZAKH_VERIFIED',generatedAt=NOW,metadataLicense='Factual source attribution; exact revision-pinned Wikisource Kazakh transcriptions licensed CC BY-SA 4.0; originals and source selection distinguished; no modern print edition claimed.',records=[folklore,poetry])
    path,_=snapshot(manifest)
    report=dict(manifest=path,checkedAt=NOW,preparedKazakhBooks=2,fullyReadableBeforeBrowserVerification=0,poetryCollections=1,completeSelectedPoems=len(POEMS),completeSelectedFolkTales=len(TALES),realCoverArt=0,sourceRightsInfo=rights_file.relative_to(ROOT).as_posix(),sourceApiFile=source_file,sourceApiSha256=sha(source.read_bytes()),sourcePoemManifest=poem_manifest,
                sourceAttribution='Anonymous folklore is attributed to oral tradition, not a fictional individual author. Shortanbay authorship is explicit in every pinned page header; author death 1881 checked against e-history.kz.',
                rightsEvidence=[LICENSE,TERMS,LAW,AUTHOR_EVIDENCE],
                limitations=['Defined curated selections, not complete author/folklore corpora or asserted print editions.','Folklore reuse is based on the exact openly published CC BY-SA transcriptions; modern adaptations are not categorically public domain.','Toraighyrov university sources remain held: actual HTTP/HTTPS acquisition timed out; extracted web-cache text was not substituted.','Кім жазықты excluded because the novel is unfinished.','Shortanbay excerpt Қожа, молда and potentially overlapping/uncertain fragments were excluded.'],
                books=[dict(title=r['title'],authors=r['authors'],language=r['languageCode'],sourceUrl=r['sourceUrl'],workType=r['rawMetadata']['workType'],sha256=r['files'][0]['sha256']) for r in manifest['records']])
    (ROOT/'docs/KAZAKH_NEXT_FULL_ACQUISITION.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(report,ensure_ascii=False),flush=True)


if __name__=='__main__':main()
