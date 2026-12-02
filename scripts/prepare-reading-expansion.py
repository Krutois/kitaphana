"""Prepare additional original prose using the existing Standard Ebooks checks."""

import importlib.util
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    'next_full_books', ROOT / 'scripts/prepare-next-full-books.py'
)
next_batch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(next_batch)
batch = next_batch.batch
batch.REPORT = ROOT / 'docs/READING_EXPANSION_ACQUISITION.json'
batch.SNAPS = ROOT / 'data/sources/snapshots/reading-expansion'
batch.SNAPS.mkdir(parents=True, exist_ok=True)
batch.base.FILES = ROOT / 'data/sources/files/reading-expansion'
batch.base.FILES.mkdir(parents=True, exist_ok=True)

# Try prepared downloads first, then acquire additional original novels.
novels = [
    'charles-dickens/martin-chuzzlewit',
    'edith-wharton/the-house-of-mirth',
    'edith-wharton/the-age-of-innocence',
    'elizabeth-gaskell/cranford',
    'elizabeth-gaskell/north-and-south',
    'frances-hodgson-burnett/a-little-princess',
    'h-rider-haggard/king-solomons-mines',
    'h-rider-haggard/she',
    'jack-london/martin-eden',
    'joseph-conrad/victory',
    'mary-shelley/the-last-man',
    'arthur-conan-doyle/sir-nigel',
    'arthur-conan-doyle/the-white-company',
    'arthur-conan-doyle/the-refugees',
    'arthur-conan-doyle/the-tragedy-of-the-korosko',
    'anthony-trollope/the-way-we-live-now',
    'anthony-trollope/can-you-forgive-her',
    'anthony-trollope/phineas-finn',
    'anthony-trollope/the-eustace-diamonds',
    'anthony-trollope/phineas-redux',
    'anthony-trollope/the-prime-minister',
    'anthony-trollope/the-dukes-children',
    'wilkie-collins/armadale',
    'wilkie-collins/the-law-and-the-lady',
    'wilkie-collins/the-new-magdalen',
    'wilkie-collins/man-and-wife',
    'henry-james/the-american',
    'henry-james/the-bostonians',
    'henry-james/the-tragic-muse',
    'herman-melville/omoo',
    'herman-melville/white-jacket',
    'herman-melville/redburn',
    'herman-melville/the-confidence-man',
    'william-makepeace-thackeray/vanity-fair',
    'william-makepeace-thackeray/the-history-of-henry-esmond',
    'george-eliot/felix-holt-the-radical',
    'fergus-hume/the-mystery-of-a-hansom-cab',
    'fergus-hume/the-green-mummy',
    'charlotte-m-yonge/the-clever-woman-of-the-family',
    'henry-seton-merriman/the-sowers',
    'henry-seton-merriman/the-vultures',
    'henry-seton-merriman/with-edged-tools',
]

batch.CANDIDATES = [('edith-wharton/ethan-frome', 'novella')] + [
    (slug, 'novel') for slug in novels
]
_, known_urls = next_batch.existing_sources()
for snapshot in batch.SNAPS.glob('*.json'):
    for record in json.loads(snapshot.read_bytes())['records']:
        known_urls.add(record['sourceUrl'])
if '--reserve' in sys.argv:
    sys.argv.remove('--reserve')
    batch.REPORT = ROOT / 'docs/READING_EXPANSION_RESERVE.json'
    batch.CANDIDATES = [(slug, 'novel') for slug in [
        'thomas-hardy/desperate-remedies',
        'thomas-hardy/under-the-greenwood-tree',
        'thomas-hardy/a-pair-of-blue-eyes',
        'thomas-hardy/the-hand-of-ethelberta',
        'thomas-hardy/the-trumpet-major',
        'thomas-hardy/a-laodicean',
        'thomas-hardy/two-on-a-tower',
        'thomas-hardy/the-woodlanders',
        'thomas-hardy/the-well-beloved',
        'nathaniel-hawthorne/the-blithedale-romance',
        'nathaniel-hawthorne/the-marble-faun',
        'robert-louis-stevenson/prince-otto',
        'robert-louis-stevenson/catriona',
        'robert-louis-stevenson/the-wrecker',
        'james-fenimore-cooper/the-last-of-the-mohicans',
        'james-fenimore-cooper/the-deerslayer',
        'james-fenimore-cooper/the-pioneers',
        'james-fenimore-cooper/the-pathfinder',
        'james-fenimore-cooper/the-prairie',
        'mark-twain/puddnhead-wilson',
        'mark-twain/personal-recollections-of-joan-of-arc',
        'robert-louis-stevenson-and-lloyd-osbourne/the-wrong-box',
        'louisa-may-alcott/little-men',
        'louisa-may-alcott/jos-boys',
        'louisa-may-alcott/an-old-fashioned-girl',
        'louisa-may-alcott/eight-cousins',
        'louisa-may-alcott/rose-in-bloom',
        'louisa-may-alcott/work',
        'william-dean-howells/the-rise-of-silas-lapham',
        'william-dean-howells/a-hazard-of-new-fortunes',
        'stephen-crane/the-red-badge-of-courage',
        'margaret-delands/john-ward-preacher',
        'sir-walter-scott/ivanhoe',
        'walter-scott/waverley',
        'walter-scott/rob-roy',
        'walter-scott/the-heart-of-midlothian',
    ]]
batch.CANDIDATES = [
    candidate for candidate in batch.CANDIDATES
    if 'https://standardebooks.org/ebooks/' + candidate[0] not in known_urls
]

if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.argv.append('25')
    batch.main()
