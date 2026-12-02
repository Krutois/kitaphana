"""Prepare reproducible, factual PG metadata and unmodified approved EPUB files.

Uses the official offline feed, not a crawl of ebook detail pages. Original
publication dates are deliberately left unknown when absent from that feed.
"""
import csv, datetime, gzip, hashlib, io, json, pathlib, re, time, urllib.request, zipfile

ROOT=pathlib.Path(__file__).resolve().parents[1]
CACHE=ROOT/'.local/import-cache'
OUT=ROOT/'data/sources'
FILES=OUT/'files/gutenberg'
CATALOG_URL='https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz'
POLICY='https://www.gutenberg.org/policy/robot_access.html'
LICENSE='https://www.gutenberg.org/policy/license.html'
LAW='https://www.wipo.int/wipolex/ru/legislation/details/19294'
APPROVED=['11','84','1342','2701','98','21076']
for directory in [CACHE,OUT,FILES]: directory.mkdir(parents=True,exist_ok=True)
last_request=0.0
def fetch(url,target,maximum=32*1024*1024):
    global last_request
    def valid(data):
        return (target.suffix!='.epub' or zipfile.is_zipfile(io.BytesIO(data))) and (target.suffix!='.pdf' or data.startswith(b'%PDF-'))
    if target.exists() and valid(target.read_bytes()): return target.read_bytes()
    for attempt in range(3):
        time.sleep(max(0,2.1-(time.monotonic()-last_request)))
        last_request=time.monotonic()
        try:
            request=urllib.request.Request(url,headers={'User-Agent':'KITAPHANA-Library/1.0 (offline catalog; controlled download)'})
            with urllib.request.urlopen(request,timeout=60) as response:
                data=response.read(maximum+1)
            if len(data)>maximum: raise ValueError('Source exceeds maximum size')
            if not valid(data): raise ValueError('Source returned HTML or an invalid format; original file not cached')
            target.write_bytes(data)
            return data
        except Exception:
            if attempt==2: raise
            time.sleep(2**attempt)

catalog=fetch(CATALOG_URL,CACHE/'pg_catalog.csv.gz')
rows=list(csv.DictReader(io.StringIO(gzip.decompress(catalog).decode('utf-8-sig'))))
lookup={row['Text#']:row for row in rows}
checked=datetime.datetime.now(datetime.timezone.utc).isoformat()
from gutenberg_authors import author
GENRES={
 'classics':('Әлем классикасы','Мировая классика','World classics'),
 'fiction':('Көркем әдебиет','Художественная литература','Fiction'),
 'fantasy':('Фэнтези','Фэнтези','Fantasy'),
 'philosophy':('Философия','Философия','Philosophy'),
 'history':('Тарих','История','History'),
 'science':('Ғылым','Наука','Science'),
 'romance':('Махаббат романдары','Любовные романы','Romance'),
 'children':('Балалар әдебиеті','Детская литература',"Children's literature"),
 'poetry':('Поэзия','Поэзия','Poetry'),
 'adventure':('Шытырман оқиға','Приключения','Adventure'),
}
def genres(row):
    text=(row['Subjects']+';'+row['Bookshelves']).lower()
    matches=[]
    rules={'fiction':['fiction','novels','stories'],'classics':['classics of literature','harvard classics'],
      'fantasy':['fantasy','fairy tales'],'philosophy':['philosophy','ethics'],
      'history':['history'],'science':['category: science','physics','astronomy','mathematics','biology'],
      'romance':['romance','love stories'],'children':['children','juvenile'],
      'poetry':['poetry','poems'],'adventure':['adventure','sea stories']}
    for slug,terms in rules.items():
        if any(term in text for term in terms):
            kk,ru,en=GENRES[slug]; matches.append({'slug':slug,'name':kk,'nameRu':ru,'nameEn':en})
    return matches
records=[];seen=set();failures=[]
ordered=[lookup[i] for i in APPROVED]+rows
for row in ordered:
    if len(records)>=500: break
    if row['Type']!='Text' or not row['Authors'].strip() or not row['Title'].strip(): continue
    if row['Text#'] not in APPROVED and not any(category in row['Bookshelves'] for category in ['Category: Novels','Category: Short Stories','Category: Poetry','Category: Plays/Drama']): continue
    if 'index of' in row['Title'].lower() or 'project gutenberg' in row['Title'].lower(): continue
    languages=[v.strip() for v in row['Language'].split(';') if v.strip()]
    if len(languages)!=1: continue # Never invent an edition's primary language.
    authors=[author(a) for a in row['Authors'].split(';') if a.strip() and '[' not in a]
    if not authors: continue
    title=' '.join(row['Title'].split())
    identity=re.sub(r'[^\w]+',' ',title.casefold()).strip()+'|'+languages[0]+'|'+';'.join(a['name'].casefold() for a in authors)
    if identity in seen: continue
    seen.add(identity)
    external=row['Text#'];approved=external in APPROVED
    rights={'status':'METADATA_ONLY','license':'Project Gutenberg catalog metadata: public domain; no full-text redistribution rights granted by this record.',
      'licenseUrl':POLICY,'jurisdiction':'Metadata only; full-text rights unreviewed',
      'evidenceUrl':CATALOG_URL,'notes':'Factual offline catalog record. Issued is the Gutenberg release date, not the original publication year. No book content imported.','checkedAt':checked}
    files=[]
    if approved:
        try:
            # Generated format files are a robot-policy exception; wait >=2s.
            is_pdf=external=='21076'
            extension='pdf' if is_pdf else 'epub'
            url=f'https://www.gutenberg.org/files/{external}/{external}-pdf.pdf' if is_pdf else f'https://www.gutenberg.org/ebooks/{external}.epub3.images'
            target=FILES/f'pg{external}.{extension}'
            try: content=fetch(url,target,25*1024*1024)
            except Exception:
                if is_pdf: raise
                url=f'https://www.gutenberg.org/cache/epub/{external}/pg{external}-images-3.epub'
                content=fetch(url,target,25*1024*1024)
            if not is_pdf:
                with zipfile.ZipFile(io.BytesIO(content)) as z:
                    if z.read('mimetype')!=b'application/epub+zip': raise ValueError('Not an EPUB')
                    texts=[z.read(n).decode('utf-8',errors='replace') for n in z.namelist() if n.lower().endswith(('.html','.xhtml','.htm'))]
                    joined='\n'.join(texts)
                    if 'Project Gutenberg' not in joined or 'LICENSE' not in joined.upper(): raise ValueError('Original PG license missing')
                    if re.search(r'Copyrighted\.\s*Read the copyright notice',joined,re.I): raise ValueError('Restricted edition')
            if not all(a.get('deathYear',9999)<1900 or (external=='21076' and a['name']=='Euclid') for a in authors): raise ValueError('Curated author lifetime review failed')
            rights={'status':'AUTHORIZED','license':'Original text not restricted by U.S. copyright; distributed verbatim with the complete Project Gutenberg License. Not CC0.',
              'licenseUrl':LICENSE,'jurisdiction':'US; KZ original-work term review (authors died before 1900)',
              'evidenceUrl':f'https://www.gutenberg.org/ebooks/{external}',
              'notes':f'Original English work, not a new translation. Author dates verified in the official catalog: '+', '.join(f"{a["name"]} ({a.get("birthYear")}-{a.get("deathYear")})" for a in authors)+f'. Original package and its license retained byte-for-byte. KZ term reference: {LAW}. No worldwide public-domain claim. Source license reviewed; PDF #21076 license is reproduced on its original first pages.',
              'checkedAt':checked}
            files=[{'format':'PDF' if is_pdf else 'EPUB','url':url,'sha256':hashlib.sha256(content).hexdigest(),'mimeType':'application/pdf' if is_pdf else 'application/epub+zip','contentFile':f'gutenberg/pg{external}.{extension}'}]
            print('FILE',external,title,len(content),flush=True)
        except Exception as error:
            failures.append({'externalId':external,'stage':'acquire','error':str(error)})
            print('FAILED',external,str(error),flush=True)
    records.append({'externalId':external,'sourceUrl':f'https://www.gutenberg.org/ebooks/{external}',
      'title':title,'authors':authors,'languageCode':languages[0],'publicationYear':None,'description':'',
      'subjects':[s.strip() for s in row['Subjects'].split(';') if s.strip()],
      'genres':genres(row),'canonicalKey':hashlib.sha256(identity.encode()).hexdigest(),
      'rights':rights,'files':files,'rawMetadata':row})
manifest={'version':1,'provider':'GUTENBERG','generatedAt':checked,'metadataLicense':'Public domain catalog metadata (Project Gutenberg robot access policy).','records':records}
(OUT/'gutenberg.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
(OUT/'acquisition-report.json').write_text(json.dumps({'catalogUrl':CATALOG_URL,'catalogSha256':hashlib.sha256(catalog).hexdigest(),'catalogRecords':len(rows),'selection':'Verified source categories Novels/Short Stories/Poetry/Plays-Drama, plus reviewed mathematical PDF. Indexes and project listings excluded.','recordsPrepared':len(records),'approvedReadable':sum(bool(r['files']) for r in records),'failures':failures,'checkedAt':checked},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('SUMMARY',len(records),'readable',sum(bool(r['files']) for r in records),'failed',len(failures),flush=True)
