import hashlib
import json
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path


SCORER = Path(__file__).with_name('score_round.py')
TIMES = (5, 12, 20, 28, 36, 44)


def png_chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))


class UnanimousGateTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        images = self.root / 'judge'
        images.mkdir()
        catalogue = json.loads(SCORER.with_name('baseline-catalogue.json').read_text())
        places = [(entry['id'], entry['label']) for entry in catalogue if entry['id'].startswith('china-')]
        self.assertEqual(len(places), 50)
        self.names = [name for _, name in places]
        manifest = {'pipeline': 'Electron WebGL2', 'buildSha256': '0' * 64,
                    'sceneIds': [scene for scene, _ in places], 'captureTimes': TIMES, 'sizes': ['1280x720']}
        (self.root / 'capture.json').write_text(json.dumps(manifest))
        header = b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', struct.pack('>IIBBBBB', 1280, 720, 8, 0, 0, 0, 0))
        pixels = png_chunk(b'IDAT', zlib.compress(bytes(1281 * 720))) + png_chunk(b'IEND', b'')
        key = {}
        self.votes = []
        for scene, name in places:
            for t in TIMES:
                frame = f'f{len(key) + 1:03}.png'
                key[frame] = {'id': scene, 't': t}
                png = header + png_chunk(b'tEXt', b'Fixture\0' + frame.encode()) + pixels
                (images / frame).write_bytes(png)
                for read in (1, 2, 3):
                    self.votes.append({'frame': frame, 'read': read, 'pick': name, 'rawResponse': f'Features | {name}',
                                       'messageId': f'{frame}:{read}', 'imageSha256': hashlib.sha256(png).hexdigest(),
                                       'model': 'fixture'})
        (self.root / 'key.json').write_text(json.dumps(key))

    def score(self, gate='--require-perfect', *args):
        (self.root / 'votes.jsonl').write_text(''.join(json.dumps(p) + '\n' for p in self.votes))
        return subprocess.run([sys.executable, str(SCORER), gate, *args, str(self.root)], capture_output=True, text=True)

    def test_accepts_all_900_reads(self):
        result = self.score()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('900/900 individual reads correct', result.stdout)

    def test_rejects_one_dissent_even_if_every_frame_has_a_majority(self):
        wrong = self.names[1]
        self.votes[0].update(pick=wrong, rawResponse=f'Features | {wrong}')
        result = self.score()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn('899/900 individual reads correct', result.stdout)
        self.assertEqual(self.score('--require-majority').returncode, 0)

    def test_rejects_a_missing_read(self):
        self.votes.pop()
        result = self.score()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn('1 missing votes', result.stdout)

    def test_rejects_a_pick_that_differs_from_the_response(self):
        self.votes[0]['rawResponse'] = f'Features | {self.names[1]}'
        result = self.score()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('recorded pick differs from response', result.stderr)

    def scoped_dragon(self):
        choices = SCORER.with_name('baseline-catalogue.json').read_bytes()
        (self.root / 'choices.json').write_bytes(choices)
        self.picker_digest = hashlib.sha256(choices).hexdigest()
        label = next(entry['label'] for entry in json.loads(choices) if entry['id'] == 'dragon')
        manifest_path = self.root / 'capture.json'
        manifest = json.loads(manifest_path.read_text())
        manifest['sceneIds'] = ['dragon']
        manifest_path.write_text(json.dumps(manifest))
        key_path = self.root / 'key.json'
        key_path.write_text(json.dumps({f'f{i:03}.png': {'id': 'dragon', 't': t} for i, t in enumerate(TIMES, 1)}))
        self.votes = self.votes[:18]
        for vote in self.votes:
            vote.update(pick=label, rawResponse=f'Features | {label}', model='claude-opus-5-5',
                        choicesSha256=self.picker_digest, buildSha256=manifest['buildSha256'])

    def score_dragon(self):
        return self.score('--require-perfect', '--scenes', 'dragon', '--picker-sha256', self.picker_digest)

    def test_scoped_scene_requires_unanimity(self):
        self.scoped_dragon()
        result = self.score_dragon()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('18/18 individual reads correct', result.stdout)
        self.votes[0].update(pick='Butterflies', rawResponse='Features | Butterflies')
        result = self.score_dragon()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn('17/18 individual reads correct', result.stdout)
        self.assertIn('FAIL dragon 17/18', result.stdout)
        self.assertNotIn('majority', result.stdout)

    def test_scoped_gate_rejects_a_restricted_choice_list(self):
        self.scoped_dragon()
        path = self.root / 'choices.json'
        path.write_text(json.dumps([r for r in json.loads(path.read_text()) if r['id'] == 'dragon']))
        result = self.score_dragon()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('full scene picker', result.stderr)

    def test_scoped_gate_rejects_wrong_model_or_build(self):
        self.scoped_dragon()
        for field, value in [('model', 'fixture'), ('buildSha256', '1' * 64)]:
            with self.subTest(field=field):
                original = self.votes[0][field]
                self.votes[0][field] = value
                result = self.score_dragon()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('wrong model, choice list, or build', result.stderr)
                self.votes[0][field] = original


if __name__ == '__main__':
    unittest.main()
