"""Create immutable <=1000-record metadata snapshots from cached official CSV.

No network and no fulltext acquisition. Existing 500 identities are retained;
additional editions use PG source identifiers, never title-based deduplication.
"""
import csv, gzip, hashlib, io, json, pathlib, argparse, re
from gutenberg_authors import author

root = pathlib.Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--target', type=int, choices=[5000, 20000, 50000], required=True)
args = parser.parse_args()
raw = (root / '.local/import-cache/pg_catalog.csv.gz').read_bytes()
seed = json.loads((root / 'data/sources/gutenberg.json').read_text(encoding='utf-8'))
records = list(seed['records'])
seen = {r['externalId'] for r in records}
for row in csv.DictReader(io.StringIO(gzip.decompress(raw).decode('utf-8-sig'))):
    if len(records) >= args.target:
        break
    external = row['Text#']
    if external in seen or row['Type'] != 'Text' or not row['Title'].strip():
        continue
    languages = [v.strip() for v in row['Language'].split(';') if v.strip()]
    if len(languages) != 1 or not re.fullmatch(r'[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*', languages[0]):
        continue
    authors = [parsed for a in row['Authors'].split(';') if (parsed := author(a)) is not None]
    title = ' '.join(row['Title'].split())
    if not authors or len(authors) > 30 or any(len(a['name']) > 400 for a in authors) or len(title) > 1000:
        continue
    subjects = [s.strip() for s in row['Subjects'].split(';') if s.strip()]
    if len(subjects) > 100 or any(len(s) > 1000 for s in subjects):
        continue
    records.append({'externalId': external, 'sourceUrl': f'https://www.gutenberg.org/ebooks/{external}',
        'title': title, 'authors': authors, 'languageCode': languages[0], 'publicationYear': None,
        'canonicalKey': f'edition:GUTENBERG:{external}', 'subjects': subjects, 'genres': [],
        'rights': {'status': 'METADATA_ONLY', 'license': seed['metadataLicense'],
            'jurisdiction': 'Metadata only; full-text rights unreviewed',
            'evidenceUrl': 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz',
            'notes': 'Distinct source edition. Issued is a PG release date, never an original publication year. No fulltext imported.',
            'checkedAt': seed['generatedAt']}, 'files': [], 'rawMetadata': row})
    seen.add(external)
if len(records) != args.target:
    raise SystemExit(f'Only {len(records)} eligible records; requested target not reached')
directory = root / 'data/sources/snapshots/parser-v2' / hashlib.sha256(raw).hexdigest()[:16]
directory.mkdir(parents=True, exist_ok=True)
paths = []
for offset in range(0, len(records), 1000):
    manifest = {**seed, 'records': records[offset:offset+1000]}
    encoded = (json.dumps(manifest, ensure_ascii=False, indent=2)+'\n').encode()
    digest = hashlib.sha256(encoded).hexdigest()
    path = directory / f'{offset:05d}-{digest[:16]}.json'
    if path.exists() and path.read_bytes() != encoded:
        raise SystemExit('Immutable snapshot collision')
    if not path.exists():
        path.write_bytes(encoded)
    paths.append({'path': path.relative_to(root).as_posix(), 'checksum': digest, 'records': len(manifest['records'])})
stage = {'target': args.target, 'catalogChecksum': hashlib.sha256(raw).hexdigest(), 'shards': paths}
stage_path = directory / f'stage-{args.target}.json'
encoded = (json.dumps(stage, indent=2)+'\n').encode()
if stage_path.exists() and stage_path.read_bytes() != encoded:
    raise SystemExit('Existing stage differs; keep its checkpoint and use a new snapshot directory')
stage_path.write_bytes(encoded)
print(stage_path.relative_to(root).as_posix())
