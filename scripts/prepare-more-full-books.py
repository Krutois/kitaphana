"""Additional genuine complete prose editions; SOURCE_VERIFIED, no database writes.

Reuse the established conservative Standard Ebooks acquisition/rights pipeline.
All source packages and literary XHTML are retained with SHA provenance. A real
reader PASS is still required before any edition becomes FULLY_READABLE.
"""
import csv
import datetime
import gzip
import importlib.util
import io
import json
import pathlib
import re
import sys
import threading
import unicodedata
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
sys.stdout.reconfigure(encoding='utf8')
spec = importlib.util.spec_from_file_location('kitaphana_source_acquisition', ROOT / 'scripts/prepare-full-books.py')
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
CHECKED = datetime.datetime.now(datetime.timezone.utc).isoformat()
base.CHECKED = CHECKED
base.FILES = ROOT / 'data/sources/files/gutenberg-more'
base.FILES.mkdir(parents=True, exist_ok=True)
_source_fetch = base.fetch
_url_locks, _url_guard = {}, threading.Lock()

def synchronized_fetch(url, target, maximum=25 * 1024 * 1024):
    # Several books may share the same cover artist. Do not race writes to one
    # immutable evidence cache file while retaining the global request throttle.
    with _url_guard:
        lock = _url_locks.setdefault(url, threading.Lock())
    with lock:
        return _source_fetch(url, target, maximum)

base.fetch = synchronized_fetch
REPORT = ROOT / 'docs/MORE_FULL_BOOKS_ACQUISITION.json'
SNAPS = ROOT / 'data/sources/snapshots/full-books'
CATALOG = ROOT / '.local/import-cache/pg_catalog.csv.gz'

# Only original-English prose; no anonymous translations, excerpts, poetry or
# known unfinished novels. Extra candidates are a bounded reserve for source or
# cover-rights failures, not permission to import unchecked editions.
CANDIDATES = [
 ('arthur-conan-doyle/a-study-in-scarlet', 'novel'),
 ('arthur-conan-doyle/the-sign-of-the-four', 'novel'),
 ('arthur-conan-doyle/the-hound-of-the-baskervilles', 'novel'),
 ('arthur-conan-doyle/the-lost-world', 'novel'),
 ('arthur-conan-doyle/the-poison-belt', 'novella'),
 ('mark-twain/the-adventures-of-huckleberry-finn', 'novel'),
 ('mark-twain/the-adventures-of-tom-sawyer', 'novel'),
 ('mark-twain/a-connecticut-yankee-in-king-arthurs-court', 'novel'),
 ('mark-twain/the-prince-and-the-pauper', 'novel'),
 ('charles-dickens/nicholas-nickleby', 'novel'),
 ('charles-dickens/our-mutual-friend', 'novel'),
 ('charles-dickens/hard-times', 'novel'),
 ('charles-dickens/dombey-and-son', 'novel'),
 ('charles-dickens/little-dorrit', 'novel'),
 ('george-eliot/middlemarch', 'novel'),
 ('george-eliot/the-mill-on-the-floss', 'novel'),
 ('george-eliot/silas-marner', 'novel'),
 ('george-eliot/daniel-deronda', 'novel'),
 ('jack-london/the-call-of-the-wild', 'novella'),
 ('jack-london/white-fang', 'novel'),
 ('jack-london/the-sea-wolf', 'novel'),
 ('jack-london/martin-eden', 'novel'),
 ('jack-london/the-iron-heel', 'novel'),
 ('joseph-conrad/lord-jim', 'novel'),
 ('joseph-conrad/nostromo', 'novel'),
 ('joseph-conrad/the-secret-agent', 'novel'),
 ('frances-hodgson-burnett/the-secret-garden', 'novel'),
 ('frances-hodgson-burnett/a-little-princess', 'novel'),
 ('oscar-wilde/the-picture-of-dorian-gray', 'novel'),
 ('bram-stoker/dracula', 'novel'),
 ('robert-louis-stevenson/kidnapped', 'novel'),
 ('robert-louis-stevenson/the-black-arrow', 'novel'),
 ('george-eliot/romola', 'novel'),
 ('henry-james/the-portrait-of-a-lady', 'novel'),
 ('henry-james/the-turn-of-the-screw', 'novella'),
 ('henry-james/the-ambassadors', 'novel'),
 ('henry-james/the-american', 'novel'),
 ('herman-melville/typee', 'novel'),
 ('herman-melville/omoo', 'novel'),
 ('frances-hodgson-burnett/little-lord-fauntleroy', 'novel'),
 ('charles-dickens/martin-chuzzlewit', 'novel'),
 ('charles-dickens/barnaby-rudge', 'novel'),
 ('charles-dickens/the-old-curiosity-shop', 'novel'),
]

def normalized_name(name):
    return sorted(re.findall(r'[a-z]+', unicodedata.normalize('NFKD', name.casefold())))

def existing_sources():
    paths = [ROOT / 'data/sources/snapshots/full-books/se-batch-b-fc605da4a5301a5581c6211483ec9ce0585214b110fedba8ec3ea61a446abfa3.json']
    identifiers = set(base.OLD_IDS + base.NEW_IDS)
    urls = set()
    for filename in paths:
        manifest = json.loads(filename.read_text(encoding='utf8'))
        for record in manifest['records']:
            identifiers.add(record['externalId'])
            urls.add(record['sourceUrl'].rstrip('/'))
            for url in record['rawMetadata']['fullBookValidation'].get('seSourceReferences', []):
                match = re.search(r'gutenberg\.org/ebooks/(\d+)', url)
                if match:
                    identifiers.add(match[1])
    return identifiers, urls

def discover_and_prepare(candidate, rows, excluded_ids, excluded_urls, reserved, lock):
    slug, work_type = candidate
    url = 'https://standardebooks.org/ebooks/' + slug
    if url in excluded_urls:
        raise ValueError('Edition already prepared in the existing batch')
    cache_key = slug.replace('/', '_')
    page_file = base.CACHE / ('more-page-' + cache_key + '.xhtml')
    page = base.fetch(url, page_file, 2 * 1024 * 1024)
    choices = re.findall(r'href="([^"]+\.epub)"[^>]*class="epub"', page.decode('utf8'))
    if not choices:
        raise ValueError('No official compatible EPUB download on this source page')
    download_url = urllib.parse.urljoin(url, choices[0]) + '?source=download'
    original_file = base.CACHE / ('more-original-' + cache_key + '.epub')
    original = base.fetch(download_url, original_file)
    with zipfile.ZipFile(io.BytesIO(original)) as archive:
        opf_path = next(name for name in archive.namelist() if name.endswith('.opf'))
        package = ET.fromstring(archive.read(opf_path))
        metadata = next(element for element in package if base.tag(element) == 'metadata')
        identifier = next(base.text(element) for element in metadata if base.tag(element) == 'identifier')
        if identifier.rstrip('/') != url:
            raise ValueError('Downloaded edition identity does not match source page')
        creators = [base.text(element) for element in metadata if base.tag(element) == 'creator']
        references = [base.text(element) for element in metadata if base.tag(element) == 'source']
        possible_ids = [match.group(1) for ref in references if (match := re.search(r'gutenberg\.org/ebooks/(\d+)', ref))]
    chosen = None
    for external in possible_ids:
        row = rows.get(external)
        if not row or external in excluded_ids or row['Type'] != 'Text' or row['Language'] != 'en':
            continue
        authors = [base.author(raw) for raw in row['Authors'].split(';') if '[' not in raw]
        if not authors or any(not author or not author.get('deathYear') or author['deathYear'] > 1930 for author in authors):
            continue
        if sorted(normalized_name(author['name']) for author in authors) != sorted(normalized_name(creator) for creator in creators):
            continue
        chosen = (external, row)
        break
    if not chosen:
        raise ValueError('No exact original-English PG bibliographic/SE author match outside existing editions')
    external, row = chosen
    with lock:
        if external in reserved:
            raise ValueError('Duplicate PG work identity within additional batch')
        reserved.add(external)
        base.SE_REPOS[external] = slug.replace('/', '_', 1)
        base.immutable_write(base.CACHE / f'se-page-{external}.xhtml', page)
        base.immutable_write(base.CACHE / f'se-compatible-{external}.epub', original)
    record = base.prepare_se(external, row)
    validation = record['rawMetadata']['fullBookValidation']
    validation.update({'workType': work_type, 'acquisitionBatch': 'MORE_FULL_BOOKS_30', 'verifiedCreatorNames': creators,
                       'identityVerification': 'SE original OPF identifier and creator names exactly matched to the cited PG factual bibliographic record; no translator edition inferred.'})
    record['rawMetadata']['originalCreatorRoles'] = {'authors': creators, 'translators': [], 'basis': 'Curated original English prose; source OPF creator matched official PG catalog author.'}
    return record

def main():
    target = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    if not 1 <= target <= 30:
        raise ValueError('This bounded batch supports 1..30 editions')
    raw = CATALOG.read_bytes()
    rows = {row['Text#']: row for row in csv.DictReader(io.StringIO(gzip.decompress(raw).decode('utf-8-sig')))}
    excluded_ids, excluded_urls = existing_sources()
    records, failures, reserved = [], [], set()
    lock = threading.Lock()
    report = {'checkedAt': CHECKED, 'editionSource': 'STANDARD_EBOOKS', 'bibliographicIdentityProvider': 'GUTENBERG',
              'catalogSha256': base.sha(raw), 'requestedAdditionalBooks': target,
              'scope': 'Complete original English prose beyond the existing 20 SE + 6 editions; exact creators, expired Kazakhstan author/art terms, CC0 editorial contributions, unmodified literary XHTML; SOURCE_VERIFIED only.',
              'prepared': [], 'failures': failures}
    def persist():
        ordered = sorted(records, key=lambda record: next(i for i, candidate in enumerate(CANDIDATES) if 'https://standardebooks.org/ebooks/' + candidate[0] == record['sourceUrl']))
        manifest = {'version': 1, 'provider': 'GUTENBERG', 'generatedAt': CHECKED,
                    'metadataLicense': 'Factual PG bibliographic identities; Standard Ebooks editorial contributions CC0; underlying original English author/art rights reviewed for Kazakhstan.', 'records': ordered}
        encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf8')
        path = SNAPS / ('se-additional-30-' + base.sha(encoded) + '.json')
        base.immutable_write(path, encoded)
        report.update({'manifest': path.relative_to(ROOT).as_posix(), 'preparedCount': len(records),
                       'prepared': [{'externalId': r['externalId'], 'title': r['title'], 'sourceUrl': r['sourceUrl'], 'sha256': r['files'][0]['sha256'], 'fullBookValidation': r['rawMetadata']['fullBookValidation']} for r in ordered]})
        REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
        return report['manifest']
    stopped = False
    # Start bounded groups of three, with the shared source request throttle.
    for index in range(0, len(CANDIDATES), 3):
        if len(records) >= target or stopped:
            break
        group = CANDIDATES[index:index + min(3, target - len(records))]
        with ThreadPoolExecutor(max_workers=3) as pool:
            tasks = {pool.submit(discover_and_prepare, candidate, rows, excluded_ids, excluded_urls, reserved, lock): candidate for candidate in group}
            for task in as_completed(tasks):
                candidate = tasks[task]
                try:
                    record = task.result()
                    records.append(record)
                    print(json.dumps({'prepared': len(records), 'title': record['title'], 'externalId': record['externalId'], 'manifest': persist()}, ensure_ascii=False), flush=True)
                except Exception as error:
                    failure = {'sourceUrl': 'https://standardebooks.org/ebooks/' + candidate[0], 'error': str(error)}
                    failures.append(failure)
                    print(json.dumps({'rejected': failure}, ensure_ascii=False), flush=True)
                    if isinstance(error, base.SourceUnavailable):
                        stopped = True
        persist()
    print(json.dumps({'manifest': persist(), 'prepared': len(records), 'failedCandidates': len(failures), 'sourceUnavailable': stopped, 'databaseWrites': 0}, ensure_ascii=False), flush=True)

if __name__ == '__main__':
    main()
