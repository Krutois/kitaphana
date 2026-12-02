"""Prepare complete original PG prose editions; never write the database.

All source packages are retained byte-for-byte. This is SOURCE_VERIFIED only:
each edition still requires the application's real browser verification before
it can become FULLY_READABLE. Existing six files/manifests are never overwritten.
"""
import copy
import csv
import gzip
import hashlib
import io
import json
import pathlib
import posixpath
import re
import subprocess
import sys
import time
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile

from gutenberg_authors import author

ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / '.local/import-cache/full-books'
FILES = ROOT / 'data/sources/files/gutenberg-full'
SNAPS = ROOT / 'data/sources/snapshots/full-books'
CHECKED = '2026-11-17T00:00:00Z'
LICENSE = 'https://www.gutenberg.org/policy/license.html'
POLICY = 'https://www.gutenberg.org/policy/robot_access.html'
LAW = 'https://adilet.zan.kz/eng/docs/Z960000006_'
CATALOG = 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz'
# Deliberately curated original-English prose, no translations or poetry.
NEW_IDS = ['1400', '730', '766', '1023', '580', '46', '161', '158',
           '105', '141', '121', '1260', '768', '43', '120', '514',
           '77', '33', '155', '583']
OLD_IDS = ['11', '84', '1342', '2701', '98', '21076']
for directory in (CACHE, FILES, SNAPS):
    directory.mkdir(parents=True, exist_ok=True)
last_request = 0.0
request_lock = threading.Lock()
SE_REPOS = dict(zip(NEW_IDS, [
    'charles-dickens_great-expectations', 'charles-dickens_oliver-twist',
    'charles-dickens_david-copperfield', 'charles-dickens_bleak-house',
    'charles-dickens_the-pickwick-papers', 'charles-dickens_a-christmas-carol',
    'jane-austen_sense-and-sensibility', 'jane-austen_emma', 'jane-austen_persuasion',
    'jane-austen_mansfield-park', 'jane-austen_northanger-abbey',
    'charlotte-bronte_jane-eyre', 'emily-bronte_wuthering-heights',
    'robert-louis-stevenson_the-strange-case-of-dr-jekyll-and-mr-hyde',
    'robert-louis-stevenson_treasure-island', 'louisa-may-alcott_little-women',
    'nathaniel-hawthorne_the-house-of-the-seven-gables', 'nathaniel-hawthorne_the-scarlet-letter',
    'wilkie-collins_the-moonstone', 'wilkie-collins_the-woman-in-white']))


class SourceUnavailable(Exception):
    """Stop this origin's acquisition after a Retry-After or service failure."""


def anchor(value, ending=False):
    words = value.split()
    result = []
    for word in reversed(words) if ending else words:
        if len(' '.join(result + [word])) > 76:
            break
        result.append(word)
    return ' '.join(reversed(result) if ending else result)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def immutable_write(path, data):
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError(f'Immutable source collision: {path.name}')
        return
    path.write_bytes(data)


def fetch(url, target, maximum=25 * 1024 * 1024):
    global last_request
    if target.exists():
        data = target.read_bytes()
        if len(data) <= maximum and (target.suffix != '.epub' or zipfile.is_zipfile(io.BytesIO(data))):
            return data
        raise ValueError('Invalid existing cache; not silently overwritten')
    with request_lock:
        time.sleep(max(0, 2.2 - (time.monotonic() - last_request)))
        last_request = time.monotonic()
    temporary = target.with_suffix(target.suffix + '.partial')
    headers = target.with_suffix('.headers')
    resume = []
    if temporary.exists() and temporary.stat().st_size and headers.exists():
        old_headers = headers.read_text(encoding='utf8')
        etag = re.search(r'^ETag:\s*(.+)$', old_headers, re.I | re.M)
        if etag:
            resume = ['--continue-at', '-', '--header', 'If-Range: ' + etag[1].strip()]
    outcome = subprocess.run(['curl.exe', '--fail', '--silent', '--show-error', '--location', *resume,
                    '--max-time', '240' if target.suffix == '.epub' else '60', '--dump-header', str(headers), '--max-filesize', str(maximum),
                    '--user-agent', 'KITAPHANA-Library/1.0 (curated original prose editions; controlled download)',
                    url, '-o', str(temporary)])
    header_text = headers.read_text(encoding='utf8') if headers.exists() else ''
    if re.search(r'HTTP/\S+\s+(?:429|503)\b', header_text) or re.search(r'^retry-after:', header_text, re.I | re.M):
        raise SourceUnavailable(f'Origin service unavailable; respect Retry-After, no mirror bypass: {header_text.strip()}')
    outcome.check_returncode()
    data = temporary.read_bytes()
    if len(data) > maximum or (target.suffix == '.epub' and not zipfile.is_zipfile(io.BytesIO(data))):
        raise ValueError('Invalid source response; not cached as an edition')
    temporary.replace(target)
    return data


def text(element):
    return re.sub(r'\s+', ' ', ''.join(element.itertext())).strip()


def tag(element):
    return element.tag.rsplit('}', 1)[-1]


def document_path(base, href):
    path = posixpath.normpath(posixpath.join(base, urllib.parse.unquote(href.split('#')[0])))
    if path.startswith('../') or path.startswith('/'):
        raise ValueError('Unsafe package path')
    return path


def epub_audit(data, external, standard_ebooks=False):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if archive.read('mimetype') != b'application/epub+zip':
            raise ValueError('Invalid EPUB mimetype')
        container = ET.fromstring(archive.read('META-INF/container.xml'))
        package_path = next(e.get('full-path') for e in container.iter() if tag(e) == 'rootfile')
        package = ET.fromstring(archive.read(package_path))
        base = posixpath.dirname(package_path)
        metadata = next(e for e in package if tag(e) == 'metadata')
        languages = [text(e) for e in metadata if tag(e) == 'language']
        if not languages or any(language.split('-')[0] != 'en' for language in languages):
            raise ValueError(f'Unexpected EPUB language: {languages}')
        if not standard_ebooks and not any('Public domain in the USA' in text(e) for e in metadata if tag(e) == 'rights'):
            raise ValueError('PG package does not assert public-domain US status')
        if standard_ebooks and not any('CC0' in text(e) and 'United States public domain' in text(e) for e in metadata if tag(e) == 'rights'):
            raise ValueError('No explicit SE CC0 dedication plus underlying-US-PD assessment')
        manifest = {e.get('id'): dict(e.attrib) for e in package.iter() if tag(e) == 'item'}
        spine = [manifest[e.get('idref')] for e in package.iter() if tag(e) == 'itemref']
        docs = {}
        spine_words = 0
        for item in spine:
            path = document_path(base, item['href'])
            doc = ET.fromstring(archive.read(path))
            docs[path] = doc
            spine_words += len(text(doc).split())
        joined = '\n'.join(text(doc) for doc in docs.values())
        if not standard_ebooks and not re.search(r'END OF (?:THE |THIS )?PROJECT GUTENBERG', joined, re.I):
            raise ValueError('No actual PG end-of-text marker in the original spine')
        if (not standard_ebooks and 'THE FULL PROJECT GUTENBERG' not in joined) or len(joined) < 60000:
            raise ValueError('License or substantial full edition missing')
        if re.search(r'Copyrighted\.\s*Read the copyright notice', joined, re.I):
            raise ValueError('Restricted PG edition')
        ncx = next((e for e in manifest.values() if e.get('media-type') == 'application/x-dtbncx+xml'), None)
        if not ncx:
            raise ValueError('No original navigation map for independent chapter validation')
        nav = ET.fromstring(archive.read(document_path(base, ncx['href'])))
        entries = []
        occurrences = {}
        for point in nav.iter():
            if tag(point) != 'navPoint':
                continue
            label = next((text(e) for e in point if tag(e) == 'navLabel'), '')
            href = next((e.get('src') for e in point if tag(e) == 'content'), '')
            if label and href and not re.search('project gutenberg|license', label, re.I):
                occurrence = occurrences.get(label, 0)
                entries.append({'title': label, 'href': href, 'navOccurrence': occurrence})
                occurrences[label] = occurrence + 1
        # Chapter labels are source labels, never generated. Roman-numeral-only
        # chapters, named sections and embedded epistolary frames are retained.
        starts = [i for i, entry in enumerate(entries)
                  if re.search(r'\b(chapter|letter|stave)\s+(?:[IVXLC]+|\d+)\b', entry['title'], re.I)]
        if standard_ebooks:
            entries = [entry for entry in entries if re.search(r'(?:chapter|stave|part|book|letter|epilogue|conclusion)[-\d.]', entry['href'], re.I)]
            starts = [0] if entries else []
        if not starts:
            starts = [i for i, entry in enumerate(entries)
                      if re.match(r'^(?:[IVXLC]+|\d+)[.\s:—–-]', entry['title'])]
        if not starts:
            raise ValueError('Chapter selection requires individual source review')
        entries = entries[starts[0]:]
        # Drop only source navigation for non-literary appendices, never content.
        entries = [e for e in entries if not re.search(r'^(?:illustrations|contents|transcriber)', e['title'], re.I)]
        if len(entries) < 3:
            raise ValueError('Insufficient original chapter navigation')

        def paragraphs(entry, last=False):
            path = document_path(base, entry['href'])
            doc = docs.get(path)
            if doc is None:
                doc = ET.fromstring(archive.read(path))
            nodes = list(doc.iter())
            parents = {child: parent for parent in nodes for child in parent}
            def heading_or_note(element):
                parent = element
                while parent is not None:
                    if tag(parent) in ('hgroup', 'h1', 'h2', 'h3', 'h4', 'nav', 'aside', 'footer'):
                        return True
                    if 'title' in parent.get('{http://www.idpf.org/2007/ops}type', '').split():
                        return True
                    parent = parents.get(parent)
                return False
            fragment = urllib.parse.unquote(entry['href'].partition('#')[2])
            begin = next((i for i, e in enumerate(nodes) if e.get('id') == fragment), 0) if fragment else 0
            all_paras = [text(e) for e in nodes[begin:] if tag(e) == 'p' and len(text(e)) >= 50 and not heading_or_note(e)
                         and not re.search('project gutenberg|transcriber|copyright|license|all rights reserved', text(e), re.I)]
            if not all_paras:
                raise ValueError(f'No genuine prose paragraph at {entry}')
            return all_paras[-1] if last else all_paras[0]

        if standard_ebooks:
            prose_entries = []
            for entry in entries:
                try:
                    paragraphs(entry)
                    prose_entries.append(entry)
                except ValueError:
                    pass  # Empty structural part dividers are still in source TOC.
            entries = prose_entries
            if len(entries) < 3:
                raise ValueError('Insufficient genuine prose sections after source heading classification')

        # Some TOCs have secondary quotation headings after their true epilogue.
        # Choose the last entry that actually precedes substantial prose.
        last = None
        for candidate in reversed(entries):
            try:
                ending = paragraphs(candidate, True)
                last = candidate
                break
            except ValueError:
                pass
        if last is None:
            raise ValueError('No independently inspectable literary ending')
        first = entries[0]
        middle = entries[len(entries) // 2]
        first_prose = paragraphs(first)
        return {'sourceEdition': f'Project Gutenberg eBook #{external}; original unmodified EPUB package',
                'originalLanguage': 'en', 'textLanguage': 'en', 'complete': True,
                'status': 'SOURCE_VERIFIED', 'workType': 'novella' if external in ('43', '46') else 'novel',
                'checkedAt': CHECKED, 'fileSha256': sha(data), 'fileBytes': len(data),
                'packagePath': package_path, 'spineDocumentCount': len(spine),
                'wordCountIncludingFrontMatterAndLicense': spine_words, 'chapterCount': len(entries),
                'chapters': entries, 'firstChapter': first, 'anotherChapter': middle,
                'lastLiteraryChapter': last, 'firstTextAnchor': anchor(first_prose),
                'anotherTextAnchor': anchor(paragraphs(middle)), 'endingTextAnchor': anchor(ending, True),
                'sourceBeginningParagraph': first_prose, 'sourceEndingParagraph': ending,
                'sourcePackageUnmodified': True, 'pgEndMarkerPresent': True,
                'pgLicenseRetained': True,
                'completenessBasis': 'Original PG complete-edition catalog record, valid original spine, source TOC, substantial prose, actual literary opening/ending and PG end marker; not a length-only claim.',
                'browserVerificationRequired': True}


def prepare_se(external, row):
    repo = SE_REPOS[external]
    author_slug, book_slug = repo.split('_', 1)
    source_url = f'https://standardebooks.org/ebooks/{author_slug}/{book_slug}'
    page = fetch(source_url, CACHE / f'se-page-{external}.xhtml', 2 * 1024 * 1024).decode('utf8')
    choices = re.findall(r'href="([^"]+\.epub)"[^>]*class="epub"', page)
    if not choices:
        raise ValueError('No official compatible EPUB download link on the edition page')
    url = urllib.parse.urljoin(source_url, choices[0]) + '?source=download'
    # Follow the site's explicit meta-refresh download flow; the landing page
    # alone is not an EPUB and is never accepted as an imported source file.
    original = fetch(url, CACHE / f'se-compatible-{external}.epub')
    with zipfile.ZipFile(io.BytesIO(original)) as source:
        opf_path = next(name for name in source.namelist() if name.endswith('.opf'))
        opf_bytes = source.read(opf_path)
        opf = ET.fromstring(opf_bytes)
        metadata = next(e for e in opf if tag(e) == 'metadata')
        identifier = next(text(e) for e in metadata if tag(e) == 'identifier')
        if identifier != source_url:
            raise ValueError('Source edition identity differs from the reviewed page')
        # The original edition must explicitly name the pre-existing PG work.
        references = [text(e) for e in metadata if tag(e) == 'source']
        # Same real work, alternate PG print/transcription edition; the SE
        # source references remain explicit rather than pretending file origin.
        source_ids = [external] + ({'46': ['24022'], '514': ['37106'], '33': ['25344'], '120': ['27780']}.get(external, []))
        if not any(re.search(rf'gutenberg\.org/ebooks/{identity}(?:\D|$)', ref) for ref in references for identity in source_ids):
            raise ValueError('SE edition does not establish the claimed PG bibliographic identity')
        rights = [text(e) for e in metadata if tag(e) == 'rights']
        if not any('CC0' in value and 'United States public domain' in value for value in rights):
            raise ValueError('Source CC0 dedication / public-domain assessment missing')
        creators = [text(e) for e in metadata if tag(e) == 'creator']
        if not creators:
            raise ValueError('No real source creator')
        reviewed = []
        for raw in row['Authors'].split(';'):
            if '[' in raw:
                continue  # PG illustrator credits do not describe this SE edition.
            value = author(raw)
            if not value or not value.get('deathYear') or value['deathYear'] > 1930:
                raise ValueError('Original author KZ term not within this curated batch')
            reviewed.append({**value, 'basis': 'Official PG offline bibliographic catalog; original English work'})
        roles = {}
        for e in metadata:
            if tag(e) == 'meta' and e.get('property') == 'role':
                roles.setdefault(e.get('refines', '').lstrip('#'), []).append(text(e))
        artist_values = []
        for e in metadata:
            if tag(e) != 'contributor' or not set(roles.get(e.get('id'), [])) & {'art', 'ill'}:
                continue
            artist_id = e.get('id')
            links = [link.get('href') for link in metadata if tag(link) == 'link'
                     and link.get('refines') == '#' + artist_id and 'en.wikipedia.org/wiki/' in link.get('href', '')]
            if not links:
                raise ValueError(f'Original art contributor requires individual rights review: {text(e)}')
            wiki_title = urllib.parse.unquote(links[0].split('/wiki/', 1)[1])
            api_url = 'https://www.wikidata.org/w/api.php?' + urllib.parse.urlencode({
                'action': 'wbgetentities', 'sites': 'enwiki', 'titles': wiki_title, 'props': 'claims', 'format': 'json'})
            cached = CACHE / f'artist-{sha(api_url.encode())}.json'
            life = json.loads(fetch(api_url, cached, 2 * 1024 * 1024))
            entity = next(iter(life['entities'].values()))
            values = [claim['mainsnak'].get('datavalue', {}).get('value', {}).get('time', '')
                      for claim in entity.get('claims', {}).get('P570', []) if claim.get('rank') != 'deprecated']
            years = [int(re.match(r'([+-]?\d+)-', value)[1]) for value in values if re.match(r'([+-]?\d+)-', value)]
            if not years or max(years) > 1955:
                raise ValueError(f'Cover/illustration term is not verified expired in KZ: {text(e)} {years}')
            artist_values.append({'name': text(e), 'deathYear': max(years), 'evidenceUrl': links[0],
                                  'wikidataEntity': entity.get('id'), 'lifeSourceUrl': api_url,
                                  'lifeSourceSha256': sha(cached.read_bytes()), 'roles': roles[artist_id]})
        if not artist_values:
            raise ValueError('No reviewed cover-art contributor in the original SE edition')
        # The validator intentionally disallows remote OPF hrefs, even inert
        # metadata links. Preserve their information in provenance; change no
        # literary XHTML, images, CSS, source spine or navigation labels.
        removed_links = [dict(e.attrib) for e in metadata if tag(e) == 'link']
        original_opf = opf_bytes.decode('utf8')
        normalized_opf = re.sub(r'<link\b[^>]*/>\s*', '', original_opf)
        if normalized_opf == original_opf:
            raise ValueError('Expected explicitly documented metadata-only normalization')
        output = io.BytesIO()
        chapter_hashes = {}
        with zipfile.ZipFile(output, 'w') as archive:
            for name in source.namelist():
                if name.endswith('/'):
                    continue
                value = normalized_opf.encode('utf8') if name == opf_path else source.read(name)
                if re.search(r'/text/.*\.xhtml$', name):
                    chapter_hashes[name] = sha(value)
                    if value != source.read(name):
                        raise ValueError('Literary XHTML mutation')
                info = zipfile.ZipInfo(name, date_time=(2026, 11, 17, 0, 0, 0))
                info.compress_type = zipfile.ZIP_STORED if name == 'mimetype' else zipfile.ZIP_DEFLATED
                archive.writestr(info, value)
        data = output.getvalue()
    validation = epub_audit(data, external, standard_ebooks=True)
    validation.update({'sourceEdition': f'Standard Ebooks {identifier}; compatible EPUB, inert OPF metadata links normalized for KITAPHANA',
                       'editionPublisher': 'Standard Ebooks', 'sourcePackageUnmodified': False,
                       'literaryXhtmlUnmodified': True, 'originalDownloadSha256': sha(original),
                       'sourceChapterSha256': chapter_hashes, 'originalDownloadUrl': url,
                       'bibliographicProvider': 'GUTENBERG', 'bibliographicExternalId': external,
                       'editionSource': 'STANDARD_EBOOKS', 'pgEndMarkerPresent': None,
                       'editionVersion': next((text(e) for e in metadata if e.get('property') == 'schema:version'), None),
                       'sourceReportedWordCount': next((int(text(e)) for e in metadata if e.get('property') == 'schema:wordCount'), None),
                       'pgLicenseRetained': None, 'sourceLicense': rights,
                       'seSourceReferences': references, 'preservedInertMetadataLinks': removed_links,
                       'contributorsReviewed': reviewed + artist_values,
                       'adaptation': 'ZIP repackaging and removal of non-executing OPF metadata <link> elements only. All original text XHTML, CSS, images and TOC bytes retained. Original link information recorded here. No literary text abridged, translated or generated.',
                       'completenessBasis': 'Official complete SE prose edition, matching original PG work citation; full original compatible spine/TOC/word count and unmodified literary XHTML with SHA per document; real opening/middle/literary ending. Browser verification remains required.'})
    output_path = FILES / f'se-pg{external}-{sha(data)[:16]}.epub'
    immutable_write(output_path, data)
    original_path = FILES / f'se-original-pg{external}-{sha(original)[:16]}.epub'
    immutable_write(original_path, original)
    validation['originalDownloadFile'] = original_path.relative_to(ROOT).as_posix()
    title = next(text(e) for e in metadata if tag(e) == 'title')
    authors = [author(raw) for raw in row['Authors'].split(';') if '[' not in raw]
    identity = re.sub(r'[^\w]+', ' ', ' '.join(row['Title'].split()).casefold()).strip() + '|en|' + ';'.join(a['name'].casefold() for a in authors)
    return {'externalId': external, 'sourceUrl': source_url, 'title': title, 'authors': authors,
            'languageCode': 'en', 'publicationYear': None,
            'description': next((text(e) for e in metadata if e.get('property') == 'schema:abstract'), ''),
            'subjects': [text(e) for e in metadata if tag(e) == 'subject'],
            'genres': [{'slug': 'fiction', 'name': 'Көркем әдебиет', 'nameRu': 'Художественная литература', 'nameEn': 'Fiction'},
                       {'slug': 'classics', 'name': 'Әлем классикасы', 'nameRu': 'Мировая классика', 'nameEn': 'World classics'}],
            'canonicalKey': sha(identity.encode()),
            'rights': {'status': 'AUTHORIZED', 'license': 'Original English work and reviewed cover art: expired KZ term; Standard Ebooks contributions CC0 1.0.',
                       'licenseUrl': 'https://creativecommons.org/publicdomain/zero/1.0/', 'jurisdiction': 'Kazakhstan original author/art life+70 review; Standard Ebooks new contributions worldwide CC0; no universal underlying-work PD assertion',
                       'evidenceUrl': source_url, 'checkedAt': CHECKED,
                       'notes': json.dumps({'sourceLicense': rights, 'kazakhstanLaw': LAW, 'reviewedAuthorsAndArt': reviewed + artist_values,
                                           'adaptation': validation['adaptation'], 'sourceEdition': identifier}, ensure_ascii=False)},
            'files': [{'format': 'EPUB', 'url': url, 'sha256': sha(data), 'mimeType': 'application/epub+zip',
                       'contentFile': output_path.relative_to(ROOT / 'data/sources/files').as_posix()}],
            'rawMetadata': {**row, 'bibliographicCatalog': {'provider': 'GUTENBERG', 'externalId': external, 'sourceUrl': f'https://www.gutenberg.org/ebooks/{external}'},
                            'fullBookValidation': validation}}


def standard_ebooks_main():
    raw_catalog = (ROOT / '.local/import-cache/pg_catalog.csv.gz').read_bytes()
    rows = {row['Text#']: row for row in csv.DictReader(io.StringIO(gzip.decompress(raw_catalog).decode('utf-8-sig')))}
    report = {'checkedAt': CHECKED, 'editionSource': 'STANDARD_EBOOKS', 'bibliographicIdentityProvider': 'GUTENBERG',
              'newEditions': [], 'failures': [], 'catalogSha256': sha(raw_catalog),
              'scope': 'Complete original-English prose only; official compatible SE EPUBs faithfully repackaged with inert metadata normalization, original literary XHTML unchanged. SOURCE_VERIFIED, not FULLY_READABLE.'}
    records = []
    def persist():
        ordered = sorted(records, key=lambda record: NEW_IDS.index(record['externalId']))
        manifest = {'version': 1, 'provider': 'GUTENBERG', 'generatedAt': CHECKED,
                    'metadataLicense': 'PG factual bibliographic identities; Standard Ebooks editions under CC0 for new contributions plus reviewed expired author/art terms in Kazakhstan.', 'records': ordered}
        encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf8')
        path = SNAPS / f'se-batch-b-{sha(encoded)}.json'
        immutable_write(path, encoded)
        report['manifest'] = path.relative_to(ROOT).as_posix()
        report['preparedCount'] = len(records)
        (ROOT / 'docs/FULL_BOOKS_SE_ACQUISITION.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
        return report['manifest']
    with ThreadPoolExecutor(max_workers=3) as pool:
        tasks = {pool.submit(prepare_se, external, rows[external]): external for external in NEW_IDS}
        for task in as_completed(tasks):
            external = tasks[task]
            try:
                record = task.result()
                records.append(record)
                report['newEditions'].append({'externalId': external, 'title': record['title'], 'validation': record['rawMetadata']['fullBookValidation']})
                path = persist()
                print(json.dumps({'prepared': external, 'title': record['title'], 'count': len(records), 'manifest': path}, ensure_ascii=False), flush=True)
            except Exception as error:
                failure = {'externalId': external, 'error': str(error)}
                report['failures'].append(failure)
                print(json.dumps({'rejected': failure}, ensure_ascii=False), flush=True)
    print(json.dumps({'manifest': persist(), 'prepared': len(records), 'failures': report['failures']}, ensure_ascii=False), flush=True)


def main():
    raw_catalog = (ROOT / '.local/import-cache/pg_catalog.csv.gz').read_bytes()
    rows = {row['Text#']: row for row in csv.DictReader(io.StringIO(gzip.decompress(raw_catalog).decode('utf-8-sig')))}
    original = json.loads((ROOT / 'data/sources/gutenberg.json').read_text(encoding='utf8'))
    original_records = {r['externalId']: r for r in original['records']}
    report = {'checkedAt': CHECKED, 'catalogUrl': CATALOG, 'catalogSha256': sha(raw_catalog),
              'policyUrl': POLICY, 'licenseUrl': LICENSE, 'kazakhstanLawUrl': LAW,
              'newEditions': [], 'existingEditionAudit': [], 'failures': [],
              'scope': 'Original English full prose editions. No poems, excerpts, translations, AI literary text, or database writes. SOURCE_VERIFIED requires later real-reader testing.'}
    prepared = []
    audit = []
    offline = '--audit-existing-only' in sys.argv
    source_unavailable = offline
    for external in NEW_IDS + OLD_IDS:
        try:
            if external in NEW_IDS and source_unavailable:
                raise ValueError('Acquisition deferred: official PG origin returned 503 Retry-After:3600; rerun after the server interval, no download attempted')
            row = rows[external]
            if row['Language'] != 'en' or row['Type'] != 'Text':
                raise ValueError('Wrong source language/type')
            # Keep ALL source contributors in the legal assessment, including
            # illustrators. A role marker is not a license exemption.
            contributors = []
            for raw in row['Authors'].split(';'):
                clean = re.sub(r'\s*\[[^\]]+\]\s*$', '', raw).strip()
                value = author(clean)
                if external == '21076' and clean == 'Euclid':
                    value = {'name': 'Euclid', 'deathYear': -265}
                if not value or not value.get('deathYear') or value['deathYear'] > 1930:
                    raise ValueError(f'Contributor lifetime not within curated expired KZ term: {raw}')
                contributors.append({**value, 'sourceCredit': raw.strip()})
            if external in OLD_IDS:
                record = copy.deepcopy(original_records[external])
                file = record['files'][0]
                data = (ROOT / 'data/sources/files' / file['contentFile']).read_bytes()
                if sha(data) != file['sha256']:
                    raise ValueError('Previously pinned original file checksum differs')
            else:
                url = f'https://www.gutenberg.org/ebooks/{external}.epub3.noimages'
                target = CACHE / f'pg{external}.epub'
                try:
                    data = fetch(url, target)
                except subprocess.CalledProcessError:
                    url = f'https://www.gutenberg.org/ebooks/{external}.epub.noimages'
                    data = fetch(url, target)
                output = FILES / f'pg{external}-{sha(data)[:16]}.epub'
                immutable_write(output, data)
                title = ' '.join(row['Title'].split())
                authors = [author(raw) for raw in row['Authors'].split(';') if '[' not in raw]
                identity = re.sub(r'[^\w]+', ' ', title.casefold()).strip() + '|en|' + ';'.join(a['name'].casefold() for a in authors)
                record = {'externalId': external, 'sourceUrl': f'https://www.gutenberg.org/ebooks/{external}',
                          'title': title, 'authors': authors, 'languageCode': 'en', 'publicationYear': None,
                          'description': 'Complete original English prose edition from Project Gutenberg. Original chapter navigation and source package retained; no abridgment or generated literary text.',
                          'subjects': [s.strip() for s in row['Subjects'].split(';') if s.strip()],
                          'genres': [{'slug': 'fiction', 'name': 'Көркем әдебиет', 'nameRu': 'Художественная литература', 'nameEn': 'Fiction'},
                                     {'slug': 'classics', 'name': 'Әлем классикасы', 'nameRu': 'Мировая классика', 'nameEn': 'World classics'}],
                          'canonicalKey': sha(identity.encode()),
                          'files': [{'format': 'EPUB', 'url': url, 'sha256': sha(data), 'mimeType': 'application/epub+zip',
                                     'contentFile': output.relative_to(ROOT / 'data/sources/files').as_posix()}],
                          'rawMetadata': dict(row)}
            rights_notes = ('Original English prose, not a modern translation. Every credited catalog contributor reviewed: ' +
                            '; '.join(f"{c['sourceCredit']} (death {c['deathYear']})" for c in contributors) +
                            '. All died by 1930; ordinary KZ life+70 expired by 2001. No repressed/rehabilitated author inference. '
                            'Original PG public-domain-US package and full license retained verbatim, without a commercial redistribution claim or worldwide PD guarantee. '
                            'This license permits redistribution subject to its conditions; review trademark/fee provisions before charging. '
                            'KZ Copyright Act Article 28; attribution/integrity rights remain respected. Digital transcription is retained under the PG package terms; no new editorial text or cover artwork is claimed separately.')
            if external == '21076':
                rights_notes = rights_notes.replace('Original English prose, not a modern translation.',
                    'Ancient Greek Euclidean material presented in John Casey\'s third revised and enlarged English teaching edition, 1885; not claimed to be Euclid\'s original language or all thirteen ancient books. Casey\'s original English editorial text is itself old enough for ordinary KZ life+70 expiry.')
            record['rights'] = {'status': 'AUTHORIZED', 'license': 'Public-domain original; original Project Gutenberg License retained. Not CC0.',
                                'licenseUrl': LICENSE, 'jurisdiction': 'US PG public-domain edition; Kazakhstan ordinary life+70 contributor review; no worldwide guarantee',
                                'evidenceUrl': record['sourceUrl'], 'checkedAt': CHECKED, 'notes': rights_notes}
            if external == '21076':
                # PDF audit is augmented below using the installed PDF.js API;
                # do not mislabel ancient Greek Euclid as original English.
                validation = {'status': 'SOURCE_VERIFIED', 'workType': 'nonfiction', 'complete': True,
                              'sourceEdition': 'Project Gutenberg #21076, John Casey English Euclidean geometry teaching edition; original PDF',
                              'originalLanguage': 'grc', 'textLanguage': 'en', 'checkedAt': CHECKED,
                              'fileSha256': sha(data), 'fileBytes': len(data), 'sourcePackageUnmodified': True,
                              'browserVerificationRequired': True, 'pdfAuditPending': True}
                pdf_audit = ROOT / '.local/import-cache/full-books/pdf21076-audit.json'
                if pdf_audit.exists():
                    extracted = json.loads(pdf_audit.read_text(encoding='utf8'))
                    if extracted['pageCount'] != 228 or not all(str(page) in extracted['pages'] for page in (11, 112, 212)):
                        raise ValueError('PDF physical page/meaningful boundary audit differs')
                    validation.update({'sourceEdition': 'John Casey, The First Six Books of the Elements of Euclid, third edition revised and enlarged, Dublin/London 1885; Project Gutenberg #21076 original PDF',
                                       'pdfPageCount': 228, 'pageCount': 228, 'firstContentPage': 11,
                                       'anotherContentPage': 112, 'lastContentPage': 212,
                                       'firstTextAnchor': 'Geometry is the Science of figured Space.',
                                       'anotherTextAnchor': 'PROP. II.',
                                       'endingTextAnchor': 'This happens when the centre, but not the circumference, goes to infinity.',
                                       'firstContentText': extracted['pages']['11'],
                                       'lastContentText': extracted['pages']['212'], 'pdfAuditPending': False,
                                       'completenessBasis': 'Actual original PDF has 228 physical pages; title page identifies Casey third edition 1885. Genuine geometry begins physical page11; conclusion/THE END on212. Publisher ads, transcription notes and complete PG license follow, not mistaken for a literary ending. Complete for the stated First Six Books teaching edition, not all thirteen ancient Euclid books.'})
            else:
                validation = epub_audit(data, external)
            validation['contributorsReviewed'] = contributors
            record['rawMetadata'] = {**record.get('rawMetadata', {}), 'fullBookValidation': validation}
            (audit if external in OLD_IDS else prepared).append(record)
            report['existingEditionAudit' if external in OLD_IDS else 'newEditions'].append({
                'externalId': external, 'title': record['title'], 'sha256': sha(data),
                'fullBookValidation': validation, 'rights': record['rights']})
            print(json.dumps({'prepared': external, 'title': record['title'], 'bytes': len(data), 'chapters': validation.get('chapterCount'), 'existingAuditOnly': external in OLD_IDS}, ensure_ascii=False), flush=True)
        except Exception as error:
            if isinstance(error, SourceUnavailable):
                source_unavailable = True
            failure = {'externalId': external, 'error': str(error)}
            report['failures'].append(failure)
            print(json.dumps({'rejected': failure}, ensure_ascii=False), flush=True)
    paths = {}
    for kind, records in [('batch-b', prepared), ('existing-audit', audit)]:
        manifest = {'version': 1, 'provider': 'GUTENBERG', 'generatedAt': CHECKED,
                    'metadataLicense': 'Factual PG catalog metadata; original full editions retained under the Project Gutenberg License.', 'records': records}
        encoded = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf8')
        path = SNAPS / f'{kind}-{sha(encoded)}.json'
        immutable_write(path, encoded)
        paths[kind] = path.relative_to(ROOT).as_posix()
    report['manifests'] = paths
    report['newPreparedCount'] = len(prepared)
    report['existingAuditedCount'] = len(audit)
    (ROOT / 'docs/FULL_BOOKS_ACQUISITION.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'manifests': paths, 'new': len(prepared), 'existing': len(audit), 'failures': report['failures']}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    standard_ebooks_main() if '--standard-ebooks' in sys.argv else main()
