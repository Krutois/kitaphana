"""Continue the established full-book importer without repeating pinned editions."""
import importlib.util
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('kitaphana_more', ROOT / 'scripts/prepare-more-full-books.py')
batch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(batch)
batch.REPORT = ROOT / 'docs/NEXT_FULL_BOOKS_ACQUISITION.json'
batch.SNAPS = ROOT / 'data/sources/snapshots/next-full-books'
batch.SNAPS.mkdir(parents=True, exist_ok=True)
batch.base.FILES = ROOT / 'data/sources/files/gutenberg-next'
batch.base.FILES.mkdir(parents=True, exist_ok=True)


def existing_sources():
    identifiers, urls = set(batch.base.OLD_IDS + batch.base.NEW_IDS), set()
    for folder in ('full-books', 'next-full-books'):
        for filename in (ROOT / 'data/sources/snapshots' / folder).glob('*.json'):
            manifest = json.loads(filename.read_text(encoding='utf8'))
            if manifest.get('provider') != 'GUTENBERG': continue
            for record in manifest.get('records', []):
                if not record.get('files'): continue
                identifiers.add(record['externalId'])
                urls.add(record['sourceUrl'].rstrip('/'))
                for url in record.get('rawMetadata', {}).get('fullBookValidation', {}).get('seSourceReferences', []):
                    match = re.search(r'gutenberg\.org/ebooks/(\d+)', url)
                    if match: identifiers.add(match[1])
    return identifiers, urls


batch.existing_sources = existing_sources
extra = [
    ('anthony-trollope/the-warden', 'novel'),
    ('anthony-trollope/barchester-towers', 'novel'),
    ('anthony-trollope/doctor-thorne', 'novel'),
    ('anthony-trollope/framley-parsonage', 'novel'),
    ('anthony-trollope/the-small-house-at-allington', 'novel'),
    ('anthony-trollope/the-last-chronicle-of-barset', 'novel'),
    ('joseph-conrad/victory', 'novel'),
    ('joseph-conrad/under-western-eyes', 'novel'),
    ('elizabeth-gaskell/north-and-south', 'novel'),
    ('elizabeth-gaskell/cranford', 'novel'),
    ('elizabeth-gaskell/mary-barton', 'novel'),
    ('elizabeth-gaskell/wives-and-daughters', 'novel'),
    ('thomas-hardy/far-from-the-madding-crowd', 'novel'),
    ('thomas-hardy/the-return-of-the-native', 'novel'),
    ('thomas-hardy/the-mayor-of-casterbridge', 'novel'),
    ('thomas-hardy/tess-of-the-durbervilles', 'novel'),
    ('thomas-hardy/jude-the-obscure', 'novel'),
    ('edith-wharton/the-house-of-mirth', 'novel'),
    ('edith-wharton/ethan-frome', 'novella'),
    ('edith-wharton/the-age-of-innocence', 'novel'),
    ('kate-chopin/the-awakening', 'novel'),
    ('charlotte-bronte/villette', 'novel'),
    ('anne-bronte/agnes-grey', 'novel'),
    ('anne-bronte/the-tenant-of-wildfell-hall', 'novel'),
    ('mary-shelley/the-last-man', 'novel'),
    ('wilkie-collins/no-name', 'novel'),
    ('wilkie-collins/armadale', 'novel'),
    ('h-rider-haggard/king-solomons-mines', 'novel'),
    ('h-rider-haggard/she', 'novel'),
    ('robert-louis-stevenson/the-master-of-ballantrae', 'novel'),
    ('henry-james/washington-square', 'novel'),
]
# The final Gaskell novel is unfinished: never count it as a complete work.
extra = [candidate for candidate in extra if candidate[0] != 'elizabeth-gaskell/wives-and-daughters']
_, pinned_urls = existing_sources()
held_urls = set()
if batch.REPORT.exists() and '--retry-held' not in sys.argv:
    previous = json.loads(batch.REPORT.read_text(encoding='utf8'))
    held_urls = {failure['sourceUrl'] for failure in previous.get('failures', [])}
if '--retry-held' in sys.argv: sys.argv.remove('--retry-held')
batch.CANDIDATES = list(dict.fromkeys(
    candidate for candidate in batch.CANDIDATES + extra
    if 'https://standardebooks.org/ebooks/' + candidate[0] not in pinned_urls | held_urls
))

if __name__ == '__main__':
    if '--list' in sys.argv:
        print(json.dumps(batch.CANDIDATES, ensure_ascii=False))
    else:
        batch.main()
