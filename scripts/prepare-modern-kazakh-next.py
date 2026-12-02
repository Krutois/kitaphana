"""Prepare a new, deduplicated batch of official Kazakh publisher links.

No protected text, artwork, descriptions or reviews are reproduced. Edition
years are never used as inferred original publication years. Reuses the existing
cached publisher catalog and source helpers; the existing importer does ingestion.
"""
import concurrent.futures
import datetime
import hashlib
import html
import json
import pathlib
import re
import runpy

BASE = runpy.run_path(str(pathlib.Path(__file__).with_name('prepare-modern-kazakh.py')))
ROOT, CACHE = BASE['ROOT'], BASE['CACHE']
NOW = datetime.datetime.now(datetime.timezone.utc).isoformat()
ROWS = {56, 70, 73, 93, 100, 108, 109, 121, 122, 163}
# Independent reports about these actual works, rather than a recent reprint.
REVIEWS = {
    70: ('https://kazpravda.kz/n/novinki-dlya-knigolyubov-bt/', 'First-hand report of the 2023 publisher presentation naming this new book.'),
    100: ('https://kazpravda.kz/n/novinki-dlya-knigolyubov-bt/', 'First-hand report of the 2023 publisher presentation naming this new book; publisher confirms a collection including recent stories.'),
    109: ('https://madeniportal.kz/literature/madeniet-portalynyn-qyzmetkeri-altyn-zebe-baigesinde-uzdikter-qataryna-ilikti', 'Contemporary literary competition report names the title novella, author and award; no claim about first collection edition.'),
    121: ('https://qazaqadebieti.kz/39081/zh-ldyzdaj-zhar-yrajtyn-zha-a-esim', 'First-hand library meeting report and interview identify the young author and this prose collection.'),
    122: ('https://e-history.kz/kz/amp/news/show/33824', '2022 interview discusses the current author and this exact newly received drama book.'),
    163: ('https://www.gov.kz/memleket/entities/sci/press/news/details/1048347?lang=kk', 'Official science ministry report identifies this book in the newly launched 2025 research series.'),
}


def main():
    catalog = BASE['fetch'](BASE['CATALOG'], 'abai-price-2026.xlsx')
    rows = [r for r in BASE['catalog_rows'](catalog) if r['rowNumber'] in ROWS]
    posts = sum([json.loads(p.read_text(encoding='utf8')) for p in CACHE.glob('abai-posts-*.json')], [])
    if not posts:
        raise ValueError('Run the existing publisher discovery first')
    old_ids = {r['externalId'] for p in (ROOT / 'data/sources/snapshots/modern-kazakh').glob('*.json')
               for r in json.loads(p.read_text(encoding='utf8'))['records']}
    records, rejected = [], []

    def prepare(row):
        title = re.sub(r'\s*\(әңгімелер\)\s*$', '', row['title']).rstrip('.')
        matches = [p for p in posts if BASE['normalized'](row['author']) in BASE['normalized'](p['title']['rendered'])
                   and BASE['normalized'](title) in BASE['normalized'](p['title']['rendered'])]
        if len(matches) != 1:
            raise ValueError('Exact unique publisher title/author match missing')
        post = matches[0]
        identifier = 'abai-publisher-' + str(post['id'])
        if identifier in old_ids:
            raise ValueError('Edition already prepared in previous publisher batch')
        source = BASE['fetch'](post['link'], 'next-book-' + str(post['id']) + '.html')
        from lxml import html as LH
        document = LH.fromstring(source)
        headings = ' '.join(document.xpath('//h1//text()'))
        if BASE['normalized'](title) not in BASE['normalized'](headings) or BASE['normalized'](row['author']) not in BASE['normalized'](headings):
            raise ValueError('Live publisher page title/author mismatch')
        evidence = REVIEWS.get(row['rowNumber'])
        return {'externalId': identifier, 'canonicalKey': 'official-edition:abai:' + str(post['id']) + ':' + row['year'],
                'sourceUrl': post['link'], 'title': title, 'authors': [{'name': row['author']}], 'languageCode': 'kk',
                'publicationYear': int(row['year']), 'description': '',
                'genres': [{'slug': 'kazakh-literature', 'name': 'Қазақ әдебиеті', 'nameRu': 'Казахская литература', 'nameEn': 'Kazakh literature'}]
                          + ([{'slug': 'contemporary-literature', 'name': 'Заманауи әдебиет', 'nameRu': 'Современная литература', 'nameEn': 'Contemporary literature'}] if evidence else []),
                'rights': {'status': 'METADATA_ONLY', 'license': 'Factual bibliographic metadata only. No permission to redistribute the protected text or publisher artwork established.',
                           'jurisdiction': 'Kazakhstan; official publisher link only', 'evidenceUrl': post['link'], 'checkedAt': NOW,
                           'notes': 'Publisher page and exact official XLSX catalog edition matched. No protected text, descriptions, reviews or cover art copied. Use the existing typographic cover fallback.'},
                'files': [], 'rawMetadata': {'recordLevel': 'edition', 'sourceDisplayName': 'Абай баспасы — ресми каталог', 'publisher': 'Абай баспасы',
                    'officialAccessLinksVerified': True, 'officialAccessLinks': [{'kind': 'BUY', 'url': post['link'], 'label': 'Абай баспасы — ресми бет'}],
                    'contemporary': {'verified': bool(evidence), 'workVerified': bool(evidence), 'editionVerified': True,
                        'editionPublicationYear': int(row['year']), 'originalPublicationYear': None,
                        'evidenceUrl': evidence[0] if evidence else BASE['CATALOG'],
                        'basis': evidence[1] if evidence else 'Only this publisher edition date is established; original work contemporaneity not inferred.'},
                    'edition': {'publisher': 'Абай баспасы', 'publicationYear': int(row['year']), 'pageCount': int(row['pages']),
                        'sourceIsbn': row['isbn'], 'isbnUnverified': True, 'sourceTitle': row['title'], 'evidenceUrl': BASE['CATALOG'],
                        'catalogRowNumber': row['rowNumber'], 'sourceCatalogSha256': BASE['sha'](catalog), 'sourcePageSha256': BASE['sha'](source)},
                    'verifiedFields': ['author', 'title', 'publisher', 'editionYear', 'officialPublisherUrl'],
                    'readingAvailabilityReason': 'NO_REDISTRIBUTION_PERMISSION'}}

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = {pool.submit(prepare, row): row for row in rows}
        for future in concurrent.futures.as_completed(futures):
            row = futures[future]
            try:
                record = future.result()
                records.append(record)
                print('Verified', record['title'], flush=True)
            except Exception as error:
                rejected.append({'title': row['title'], 'reason': str(error)})
    records.sort(key=lambda r: r['externalId'])
    manifest = {'version': 1, 'provider': 'OPEN_LICENSED', 'generatedAt': NOW,
                'metadataLicense': 'Factual bibliographic metadata and official publisher links only; literary text and artwork remain protected.', 'records': records}
    encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
    target = ROOT / 'data/sources/snapshots/modern-kazakh-next' / (hashlib.sha256(encoded).hexdigest() + '.json')
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.read_bytes() != encoded:
        raise ValueError('Immutable manifest collision')
    if not target.exists():
        target.write_bytes(encoded)
    report = {'manifest': target.relative_to(ROOT).as_posix(), 'checkedAt': NOW, 'kazakhBooks': len(records),
              'contemporaryWorksVerified': sum(r['rawMetadata']['contemporary']['verified'] for r in records),
              'fullyReadableBooks': 0, 'licensedRealCovers': 0, 'protectedFullTextsDownloaded': 0,
              'sourceCatalog': BASE['CATALOG'], 'sourceCatalogSha256': BASE['sha'](catalog), 'rejected': rejected,
              'books': [{'title': r['title'], 'author': r['authors'][0]['name'], 'url': r['sourceUrl'], 'reason': 'NO_REDISTRIBUTION_PERMISSION'} for r in records]}
    (ROOT / 'docs/MODERN_KAZAKH_NEXT_ACQUISITION.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    import sys
    sys.stdout.reconfigure(encoding='utf8')
    main()
