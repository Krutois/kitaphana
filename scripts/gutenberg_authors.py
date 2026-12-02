"""Shared parsing of PG author names, with contributor roles kept only in rawMetadata."""
import re

def author(raw):
    raw = raw.strip()
    if not raw or '[' in raw:
        return None
    years = re.search(r',\s*(-?\d{1,4}\??)?\s*-\s*(-?\d{1,4}\??)?\s*$', raw)
    if years and not any(years.groups()):
        years = None
    name = raw[:years.start()] if years else raw
    result = {'name': name.strip()}
    if years:
        if years[1]: result['birthYear'] = int(years[1].rstrip('?'))
        if years[2]: result['deathYear'] = int(years[2].rstrip('?'))
    return result
