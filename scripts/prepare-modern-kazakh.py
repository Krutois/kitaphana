"""Prepare verified contemporary publisher links without claiming reading rights.

KITAP's historical CC publicity is not an edition-specific licence. Its current
terms require permission to reproduce content. This acquisition therefore fails
closed for mirroring and records exact publisher editions and official links.
No protected text, cover, rating or publisher description is copied.
"""
import datetime
import hashlib
import html
import json
import pathlib
import re
import subprocess
import time
import unicodedata
import xml.etree.ElementTree as ET
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local/import-cache/modern-kazakh'
SNAPS = ROOT / 'data/sources/snapshots/modern-kazakh'
for folder in (CACHE, SNAPS):
    folder.mkdir(parents=True, exist_ok=True)
CATALOG = 'https://abaibook.kz/wp-content/uploads/2026/01/abaj-baspasy_-prajs-2.xlsx'
TERMS = 'https://kitap.kz/policy/agreement'
NOW = datetime.datetime.now(datetime.timezone.utc).isoformat()
WORK_REVIEWS = {
    'Ит тірлік': {
        'evidenceUrl': 'https://qazaqadebieti.kz/21084/it-tirlik-b-l-sh-yrly-gime',
        'evidenceDate': '2019-07-12',
        'basis': 'Primary interview with Esbolat Aydabosyn about writing the title story; publisher confirms the modern collection includes that story. Does not establish the collection first-edition year.'},
    'Алып балық күрсінгенде': {
        'evidenceUrl': 'https://qazaqadebieti.kz/53431/ara-s-zdi-b-ri-proza-emes',
        'evidenceYear': 2025,
        'basis': 'Primary Writers Union literary report reviewing prose books released during 2024 explicitly discusses Asylbek Ikhsan and this story/novella collection. Does not claim it is the first edition.'},
    'Әулиеағаш жапырағындағы жас': {
        'evidenceUrl': 'https://massaget.kz/zhaaly/jalyinnan-shyikkan-22-ktaptyin-tusaukeser-ott-5691/',
        'evidenceDate': '2012-11-15',
        'basis': 'Contemporaneous first-hand report of the new Jas Tolqyn books launch explicitly names Darkhan Beisenbekuly and this prose collection among young contemporary authors. The imported 2024 publisher edition is a later edition; original first-edition year not asserted.'},
}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def fetch(url, filename):
    target = CACHE / filename
    if not target.exists():
        partial = target.with_suffix('.partial')
        subprocess.run(['curl.exe', '--fail', '--silent', '--show-error', '--max-time', '50',
            '--retry', '2', '--retry-delay', '5', '--user-agent', 'KITAPHANA/1.0 (bibliographic source verification)', url, '-o', str(partial)], check=True)
        partial.replace(target)
        time.sleep(2)
    return target.read_bytes()

def catalog_rows(data):
    ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    import io
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        strings = [''.join(t.itertext()) for t in ET.fromstring(archive.read('xl/sharedStrings.xml')).findall('m:si', ns)]
        rows = []
        for row in ET.fromstring(archive.read('xl/worksheets/sheet1.xml')).findall('.//m:row', ns):
            values = {}
            for cell in row.findall('m:c', ns):
                value = cell.find('m:v', ns)
                inline = cell.find('m:is', ns)
                values[re.sub(r'\d', '', cell.attrib['r'])] = strings[int(value.text)] if cell.get('t') == 's' and value is not None else value.text if value is not None else ''.join(inline.itertext()) if inline is not None else ''
            if values.get('A', '').isdigit():
                rows.append({'rowNumber': int(values['A']), 'author': values.get('B', '').strip(), 'title': values.get('C', '').strip(),
                    'genre': values.get('D', '').strip(), 'pages': values.get('E', ''), 'year': values.get('H', ''), 'isbn': values.get('J', '')})
        return rows

def normalized(text):
    return ''.join(c for c in unicodedata.normalize('NFKC', html.unescape(text)).casefold() if c.isalnum())

def main():
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--limit', type=int, default=20)
    args = parser.parse_args()
    if not 1 <= args.limit <= 100:
        raise ValueError('limit must be 1..100')
    catalog = fetch(CATALOG, 'abai-price-2026.xlsx')
    rows = catalog_rows(catalog)
    posts = []
    for page in range(1, 5):
        url = 'https://abaibook.kz/wp-json/wp/v2/posts?per_page=100' + (f'&page={page}' if page > 1 else '') + '&_fields=id,slug,title,link'
        result = json.loads(fetch(url, f'abai-posts-{page}.json'))
        if not isinstance(result, list):
            raise ValueError('Invalid official publisher response')
        posts.extend(result)
        if len(result) < 100:
            break
    records, skipped = [], []
    # These are contemporary prose/essay/play collections, not reprints of
    # classical originals. No individual poem cards or presumed public domain.
    excluded_authors = {'Антуан Де Сент-экзюпери', 'Бақытжан Момышұлы', 'Василий Шупейкин', 'Любовь Шашкова', 'Оспанхан Аубакиров',
        'Заманбек Әбдешев (қырғыз тілінен аударған)', 'М.Әуезовтың 125 ж толуына.', 'Даниял Ысқақов', 'Әшімханұлы Ә, Әуелбек, Байтұрсынұлы Д', 'Ержан Алаштуған (құрастырушы)'}
    genres = {'Проза', 'Пьесалар', 'Проза/Пьесалар', 'Деректі/Мақалалар', 'Сатира', 'Роман', 'Деректі/Проза', 'Деректі/Зерттеу'}
    eligible = [row for row in rows if row['rowNumber'] >= 30 and row['genre'] in genres and row['author'] not in excluded_authors]
    eligible.sort(key=lambda row: (row['genre'] not in {'Проза', 'Роман', 'Проза/Пьесалар', 'Пьесалар'}, -int(row['year']), row['rowNumber']))
    for row in eligible:
        matches = [post for post in posts if normalized(row['author']) in normalized(post['title']['rendered']) and normalized(row['title']) in normalized(post['title']['rendered'])]
        if len(matches) != 1:
            skipped.append({'author': row['author'], 'title': row['title'], 'reason': 'No exact author/title match to a unique official publisher book page'})
            continue
        post = matches[0]
        url = post['link']
        if not url.startswith('https://abaibook.kz/'):
            raise ValueError('Official source host mismatch')
        work_type = 'poetry_collection' if row['genre'] == 'Поэзия' else 'edition'
        work_review = WORK_REVIEWS.get(row['title'])
        contemporary = {'verified': work_review is not None, 'workVerified': work_review is not None,
            'editionVerified': True, 'editionPublicationYear': int(row['year']), 'originalPublicationYear': None,
            **(work_review or {'evidenceUrl': CATALOG, 'basis': 'Exact publisher edition year only; independent work-contemporaneity review not completed.'})}
        # The catalog gives edition year, not proven first-publication year.
        # Preserve that distinction instead of fabricating an original year.
        records.append({'externalId': 'abai-publisher-' + str(post['id']), 'canonicalKey': 'official-edition:abai:' + str(post['id']) + ':' + row['year'],
            'sourceUrl': url, 'title': row['title'], 'authors': [{'name': row['author']}], 'languageCode': 'kk', 'publicationYear': int(row['year']),
            'description': '', 'genres': [{'slug': 'kazakh-literature', 'name': 'Қазақ әдебиеті', 'nameRu': 'Казахская литература', 'nameEn': 'Kazakh literature'},
                {'slug': 'contemporary-literature', 'name': 'Заманауи әдебиет', 'nameRu': 'Современная литература', 'nameEn': 'Contemporary literature'}],
            'rights': {'status': 'METADATA_ONLY', 'license': 'Factual bibliographic metadata only. No licence to mirror the copyrighted text, translation, editing, cover or illustrations has been established.',
                'jurisdiction': 'Kazakhstan; official publisher link only', 'evidenceUrl': url, 'checkedAt': NOW,
                'notes': 'Exact author/title matched to the publisher book page and current publisher XLSX catalog. Edition year, page count and ISBN provenance retained; no first-publication year inferred. This record links to the official publisher for ordering and must not be represented as locally readable. No protected description or book text copied.'},
            'files': [], 'rawMetadata': {'recordLevel': work_type, 'publisher': 'Абай баспасы',
                'officialAccessLinksVerified': True, 'officialAccessLinks': [{'kind': 'BUY', 'url': url, 'label': 'Абай баспасы — ресми бет'}],
                'contemporary': contemporary,
                'edition': {'publisher': 'Абай баспасы', 'publicationYear': int(row['year']), 'pageCount': int(row['pages']), 'sourceIsbn': row['isbn'], 'isbnUnverified': True,
                    'evidenceUrl': CATALOG, 'catalogRowNumber': row['rowNumber'], 'sourceCatalogSha256': sha(catalog)},
                'verifiedFields': ['author', 'title', 'publisher', 'editionYear', 'officialPublisherUrl'],
                'readingAvailabilityReason': 'NO_REDISTRIBUTION_PERMISSION'}})
        if len(records) >= args.limit:
            break
    manifest = {'version': 1, 'provider': 'OPEN_LICENSED', 'generatedAt': NOW,
        'metadataLicense': 'Factual bibliographic metadata and official publisher links only; copyrighted literary text and cover rights remain with their holders.', 'records': records}
    encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
    target = SNAPS / (sha(encoded) + '.json')
    if not target.exists():
        target.write_bytes(encoded)
    report = {'manifest': target.relative_to(ROOT).as_posix(), 'checkedAt': NOW, 'locallyReadableBooks': 0, 'officialPublisherLinks': len(records),
        'distinctAuthors': len({r['authors'][0]['name'] for r in records}), 'language': 'kk', 'protectedFullTextsDownloaded': 0,
        'sourceCatalog': CATALOG, 'sourceCatalogSha256': sha(catalog),
        'rightsFindings': [{'source': TERMS, 'finding': 'Current primary KITAP terms require subscription and do not grant third-party reproduction. Historical general Creative Commons descriptions are insufficient edition-level permission.', 'clauses': ['2.1.4', '4.2.3']},
            {'source': 'https://guides.library.ucla.edu/centralasianstudies/kazakhlibraries', 'finding': 'Secondary guide reports historical Creative Commons project; no exact modern edition licence or downloadable licensed file identified.'},
            {'source': 'https://akberen.com/product/bplmagan-balalyk-shak/', 'finding': 'The author officially sells a PDF. A purchase option does not grant KITAPHANA redistribution rights.'}],
        'firstPublicationYearInferred': False, 'independentlyVerifiedContemporaryWorks': sum(1 for record in records if record['rawMetadata']['contemporary']['workVerified']), 'workReviews': WORK_REVIEWS, 'skipped': skipped,
        'books': [{'title':r['title'], 'author':r['authors'][0]['name'], 'editionYear':r['publicationYear'], 'url':r['sourceUrl']} for r in records]}
    (ROOT / 'docs/MODERN_KAZAKH_ACQUISITION.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'manifest': report['manifest'], 'officialPublisherLinks':len(records), 'locallyReadableBooks':0, 'distinctAuthors':report['distinctAuthors']}, ensure_ascii=False), flush=True)

if __name__ == '__main__':
    import sys
    sys.stdout.reconfigure(encoding='utf8')
    main()
