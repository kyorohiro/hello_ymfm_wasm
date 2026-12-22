# SPDX-License-Identifier: BSD-3-Clause
"""Run CPS1 preview checks from source through the packaged app, without game data."""
import os
from pathlib import Path
import posixpath
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def run(*cmd, **kwargs):
    print('+', *cmd, flush=True)
    subprocess.run(cmd, check=True, cwd=ROOT, **kwargs)


def check_docs(bundle):
    names = set(bundle.namelist())
    base = 'synth-cps1/'
    for doc in ['README.md', 'REFERENCES.md', 'sequencer/README.md',
                'sequencer/TODO.md', 'sequencer/OPCODES.md', 'sequencer/VERIFICATION.md']:
        path = base + doc
        for link in re.findall(r'\]\(([^)#\s]+)', bundle.read(path).decode()):
            if ':' in link:
                continue
            target = posixpath.normpath(posixpath.join(posixpath.dirname(path), link))
            if target not in names:
                raise ValueError(f'{path}: missing {link}')
    for name in ['llms.txt', 'tetorica-cps1.d.ts', 'for-ai.md']:
        if bundle.read(base + name) != (ROOT / 'docs/synth-cps1' / name).read_bytes():
            raise ValueError(f'Reference differs: {name}')
    for score in (ROOT / 'docs/synth-cps1/sequencer').glob('*.seq'):
        if bundle.read(base + 'sequencer/' + score.name) != score.read_bytes():
            raise ValueError(f'Score differs: {score.name}')


def main():
    tests = sorted((ROOT / 'docs/synth-cps1').glob('*.test.mjs'))
    tests += sorted((ROOT / 'scripts').glob('*cps1*.test.mjs'))
    run('node', '--test', *(str(p.relative_to(ROOT)) for p in tests))
    run('python3', '-B', 'scripts/probe_cps1_hoot_test.py')
    with tempfile.TemporaryDirectory(prefix='cps1-preview-') as tmp:
        version = Path(tmp).name
        archive = ROOT / 'release' / f'tetorica_cps1_synth_{version}_itch.zip'
        run('node', 'scripts/package_itch_cps1_synth.mjs', version)
        try:
            with zipfile.ZipFile(archive) as bundle:
                check_docs(bundle)
                bundle.extractall(tmp)
        finally:
            archive.unlink()
        env = os.environ.copy()
        monaco = env.pop('MONACO_MIN', None)
        run('node', 'scripts/check_cps1_synth.mjs', tmp, env=env)
        if monaco:
            run('node', 'scripts/check_cps1_synth.mjs', tmp, env=dict(env, MONACO_MIN=monaco))
        else:
            print('Monaco not tested. Set MONACO_MIN to the local Monaco 0.52.2 min directory.')


if __name__ == '__main__':
    main()
