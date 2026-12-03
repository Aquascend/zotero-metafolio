"""Build the XPI and updates.json. Attach both to the latest stable v<version> release."""

import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def main():
    root = Path(__file__).resolve().parent
    source = root / 'addon'
    manifest = json.loads((source / 'manifest.json').read_text(encoding='utf-8'))
    output = root / f"metafolio-{manifest['version']}.xpi"
    temporary = output.with_suffix('.xpi.tmp')
    with ZipFile(temporary, 'w') as package:
        for path in sorted(source.rglob('*')):
            if path.is_file():
                entry = ZipInfo(path.relative_to(source).as_posix())
                entry.compress_type = ZIP_DEFLATED
                entry.external_attr = 0o100644 << 16
                package.writestr(entry, path.read_bytes())
    temporary.replace(output)
    zotero = manifest['applications']['zotero']
    version = manifest['version']
    project = 'https://github.com/Aquascend/zotero-metafolio'
    update = {
        'version': version,
        'update_link': f'{project}/releases/download/v{version}/{output.name}',
        'update_hash': 'sha256:' + hashlib.sha256(output.read_bytes()).hexdigest(),
        'applications': {'zotero': {key: zotero[key] for key in ('strict_min_version', 'strict_max_version')}},
    }
    index = root / 'updates.json'
    data = {'addons': {zotero['id']: {'updates': [update]}}}
    index.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(output)
    print(index)


if __name__ == '__main__':
    main()
