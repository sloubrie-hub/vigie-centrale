"""Generate the compact, versioned France Travail ROME open-data index.

Usage: python scripts/import-rome-skills.py /path/to/rome-json.zip
Source: https://api.francetravail.fr/api-nomenclatureemploi/v1/open-data/json
France Travail, Licence Ouverte. No offers or personal data in this index.
"""
import gzip
import json
import re
import sys
import zipfile
from pathlib import Path

TYPES = (
    ('savoir_faire', 'enjeux'),
    ('savoirs', 'categories'),
    ('savoir_etre_professionnel', 'enjeux'),
)

def decode(data):
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        return data.decode('cp1252')

def build(zip_path):
    with zipfile.ZipFile(zip_path) as bundle:
        version = decode(bundle.read('version.txt'))
        version_id = int(re.search(r'Numero de version\s*:\s*(\d+)', version)[1])
        date = re.search(r'Date de publication\s*:\s*(\d{2}/\d{2}/\d{4})', version)[1]
        tables = [n for n in bundle.namelist() if re.fullmatch(r'unix_fiche_emploi_metier_v\d+\.json', n)]
        if len(tables) != 1 or bundle.getinfo(tables[0]).file_size > 64*1024*1024:
            raise ValueError('Table des fiches ROME absente, ambiguë ou trop volumineuse')
        entries = json.loads(decode(bundle.read(tables[0])))
    labels, roles = {}, {}
    for entry in entries:
        code = entry['rome']['code_rome']
        if code in roles or not re.fullmatch(r'[A-Z]\d{4}', code):
            raise ValueError(f'Code ROME absent, ambigu ou invalide : {code!r}')
        categories = []
        for kind, grouping in TYPES:
            id_order = {}
            groups = entry.get('competences', {}).get(kind) or {}
            for group in groups.get(grouping, []):
                for item in group['items']:
                    cid = int(item['code_ogr'])
                    label = item['libelle'].strip()
                    if not label:
                        raise ValueError(f'Libellé vide : {cid}')
                    if labels.setdefault(str(cid), label) != label:
                        raise ValueError(f'Libellé incohérent pour le code OGR {cid}')
                    id_order[cid] = id_order.get(cid, False) or item.get('coeur_metier') == 'Principale'
            categories.append([cid if principal else -cid for cid, principal in id_order.items()])
        roles[code] = [entry['rome']['intitule'], *categories]
    return {'version': version_id, 'published': date, 'labels': labels, 'roles': roles}

if __name__ == '__main__':
    dest = Path(__file__).resolve().parents[1] / 'lib/data/rome-skills.json.gz'
    result = build(sys.argv[1])
    dest.write_bytes(gzip.compress((json.dumps(result, ensure_ascii=False, separators=(',', ':'), sort_keys=True) + '\n').encode('utf-8'), mtime=0))
    print(f"ROME v{result['version']}: {len(result['roles'])} fiches, {len(result['labels'])} codes de compétences")
