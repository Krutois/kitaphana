"""Prepare source-verified publisher editions without copying protected content."""

import datetime
import hashlib
import json
import pathlib
import runpy

from lxml import html


ROOT = pathlib.Path(__file__).resolve().parents[1]
BASE = runpy.run_path(str(ROOT / 'scripts/prepare-modern-kazakh.py'))
SNAPSHOTS = ROOT / 'data/sources/snapshots/december-kazakh'
LEGACY_OUTPUT = ROOT / 'data/imports/december-kazakh-metadata.json'
REPORT = ROOT / 'docs/DECEMBER_ACQUISITION.json'
ROWS = {10, 11, 21}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def save_manifest(data):
    SNAPSHOTS.mkdir(parents=True, exist_ok=True)
    target = SNAPSHOTS / (sha(data) + '.json')
    if target.exists() and target.read_bytes() != data:
        raise ValueError('Immutable manifest checksum collision')
    if not target.exists():
        target.write_bytes(data)
    return target.relative_to(ROOT).as_posix()


def main():
    existing_snapshots = sorted(SNAPSHOTS.glob('*.json'))
    previous_path = existing_snapshots[0] if existing_snapshots else LEGACY_OUTPUT
    if previous_path.exists():
        source = previous_path.read_bytes()
        previous = json.loads(source)
        manifest_path = save_manifest(source)
        if REPORT.exists():
            report = json.loads(REPORT.read_text(encoding='utf8'))
            report['manifest'] = manifest_path
            REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
        print(json.dumps({'manifest': manifest_path,
                          'preparedBooks': len(previous['records']),
                          'reusedImmutableManifest': True}))
        return
    catalog = BASE['fetch'](BASE['CATALOG'], 'abai-price-2026.xlsx')
    rows = [row for row in BASE['catalog_rows'](catalog) if row['rowNumber'] in ROWS]
    posts = [post for filename in BASE['CACHE'].glob('abai-posts-*.json')
             for post in json.loads(filename.read_text(encoding='utf8'))]
    existing = {record['externalId']
                for filename in (ROOT / 'data/sources/snapshots').glob('modern-kazakh*/*.json')
                for record in json.loads(filename.read_text(encoding='utf8')).get('records', [])}
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    records, rejected = [], []
    for row in rows:
        matches = [post for post in posts
                   if BASE['normalized'](row['author']) in BASE['normalized'](post['title']['rendered'])
                   and BASE['normalized'](row['title']) in BASE['normalized'](post['title']['rendered'])]
        if len(matches) != 1:
            rejected.append({'title': row['title'], 'reason': 'No unique exact publisher match'})
            continue
        post = matches[0]
        identity = 'abai-publisher-' + str(post['id'])
        if identity in existing:
            rejected.append({'title': row['title'], 'reason': 'Already prepared; do not reimport'})
            continue
        try:
            source = BASE['fetch'](post['link'], 'december-' + str(post['id']) + '.html')
            heading = ' '.join(html.fromstring(source).xpath('//h1//text()'))
            if any(BASE['normalized'](row[field]) not in BASE['normalized'](heading)
                   for field in ('title', 'author')):
                raise ValueError('Exact live publisher heading differs from catalog')
        except Exception as error:
            rejected.append({'title': row['title'], 'url': post['link'], 'reason': str(error)})
            continue
        records.append({
            'externalId': identity,
            'canonicalKey': 'official-edition:abai:' + str(post['id']) + ':' + row['year'],
            'sourceUrl': post['link'], 'title': row['title'],
            'authors': [{'name': row['author']}], 'languageCode': 'kk',
            'publicationYear': int(row['year']), 'description': '',
            'genres': [{'slug': 'kazakh-literature', 'name': 'Қазақ әдебиеті',
                        'nameRu': 'Казахская литература', 'nameEn': 'Kazakh literature'}],
            'files': [],
            'rights': {'status': 'METADATA_ONLY',
                       'license': 'Factual bibliographic metadata only; no permission to mirror protected text or publisher artwork established.',
                       'jurisdiction': 'Kazakhstan; official publisher edition link only',
                       'evidenceUrl': post['link'], 'checkedAt': now,
                       'notes': 'Publisher title/author and exact catalog edition matched. Edition year does not assert original publication year. No literary text, cover art, publisher description or biography reproduced.'},
            'rawMetadata': {
                'recordLevel': 'edition', 'publisher': 'Абай баспасы',
                'sourceDisplayName': 'Абай баспасы — ресми каталог',
                'officialAccessLinksVerified': True,
                'officialAccessLinks': [{'kind': 'BUY', 'url': post['link'],
                                         'label': 'Абай баспасы — ресми бет'}],
                'edition': {'publisher': 'Абай баспасы', 'publicationYear': int(row['year']),
                            'pageCount': int(row['pages']), 'sourceIsbn': row['isbn'],
                            'isbnUnverified': True, 'catalogRowNumber': row['rowNumber'],
                            'evidenceUrl': BASE['CATALOG'], 'sourceCatalogSha256': sha(catalog)},
                'publisherPageSha256': sha(source),
                'verifiedFields': ['author', 'title', 'publisher', 'editionYear', 'officialPublisherUrl'],
                'readingAvailabilityReason': 'NO_REDISTRIBUTION_PERMISSION'}})
    manifest = {'version': 1, 'provider': 'KAZAKH_VERIFIED', 'generatedAt': now,
                'metadataLicense': 'Factual publisher bibliographic metadata only; protected source content not reproduced.',
                'records': records}
    manifest_path = save_manifest((json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf8')) if records else None
    report = {'checkedAt': now, 'manifest': manifest_path,
              'preparedBooks': len(records), 'fullyReadableAdded': 0, 'databaseModified': False,
              'rejected': rejected,
              'fullTextAcquisition': [
                  {'title': title, 'url': 'https://www.toraigyrov.tou.edu.kz/' + page + '.html',
                   'result': 'University source identified and browser-indexed text inspected. Direct source acquisition failed with connection timeout; no full source HTML, faithful stanza structure or complete EPUB acquired. No book imported or marked readable.',
                   'nextStep': 'Acquire both complete original HTML pages when university is reachable; preserve original sections, verse lines and stanzas in one author collection.'}
                  for title, page in [('Адасқан өмір', '1'), ('Кедей', '2')]],
              'books': [{'title': record['title'], 'authors': record['authors'],
                         'sourceUrl': record['sourceUrl']} for record in records]}
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'manifest': report['manifest'], 'preparedBooks': len(records),
                      'rejected': len(rejected), 'fullyReadableAdded': 0}))


if __name__ == '__main__':
    main()
