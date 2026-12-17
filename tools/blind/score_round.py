import argparse
import collections
import hashlib
import json
import re
import sys
from pathlib import Path


def score_round(roots, gate=None, scene_ids=None, picker_digest=None):
    scoped = scene_ids is not None
    if scoped:
        if gate != 'unanimous' or len(roots) != 1:
            raise ValueError('A scene scope requires the perfect gate and one captured build')
        expected_scenes = set(scene_ids)
        raw_choices = (roots[0] / 'choices.json').read_bytes()
        choices_digest = hashlib.sha256(raw_choices).hexdigest()
        catalogue = json.loads(raw_choices)
        current = {entry['id']: entry['label'] for entry in catalogue}
        if choices_digest != picker_digest or len(catalogue) != len(current):
            raise ValueError('Blind choices must cover the full scene picker')
        labels = {label: id for id, label in current.items()}
        if not expected_scenes or len(expected_scenes) != len(scene_ids) or not expected_scenes <= set(current) or len(labels) != len(current):
            raise ValueError('Select distinct registered scenes with unique display labels')
    else:
        catalogue = json.loads(Path(__file__).with_name('baseline-catalogue.json').read_text())
        labels = {r['label']: r['id'] for r in catalogue if r['id'].startswith('china-')}
        expected_scenes = set(labels.values())
    expected_times = {5, 12, 20, 28, 36, 44}
    if gate:
        if len(roots) != 1:
            raise ValueError('Perfect recognition requires a single captured build')
        capture = json.loads((roots[0] / 'capture.json').read_text())
        if (capture['pipeline'] != 'Electron WebGL2' or not re.fullmatch(r'[0-9a-f]{64}', capture['buildSha256'])
                or len(capture['sceneIds']) != len(expected_scenes) or set(capture['sceneIds']) != expected_scenes
                or len(capture['captureTimes']) != len(expected_times) or set(capture['captureTimes']) != expected_times
                or '1280x720' not in capture['sizes']):
            raise ValueError('Capture provenance does not cover the complete catalogue')
    results = collections.defaultdict(dict)
    missing = 0
    message_ids = set()
    image_hashes = set()
    models = set()
    for root in roots:
        key = json.loads((root / 'key.json').read_text())
        hashes = {}
        if gate:
            for frame in key:
                if not re.fullmatch(r'f\d+\.png', frame):
                    raise ValueError(f'{root}: invalid anonymised file name {frame}')
                payload = (root / 'judge' / frame).read_bytes()
                if payload[:8] != b'\x89PNG\r\n\x1a\n' or payload[16:24] != b'\x00\x00\x05\x00\x00\x00\x02\xd0':
                    raise ValueError(f'{root}: {frame} must be a 1280×720 PNG')
                digest = hashlib.sha256(payload).hexdigest()
                if digest in image_hashes:
                    raise ValueError(f'{root}: repeated image {frame}')
                hashes[frame] = digest
                image_hashes.add(digest)
        votes = collections.defaultdict(dict)
        for line in (root / 'votes.jsonl').read_text().splitlines():
            vote = json.loads(line)
            frame, read, pick = vote['frame'], vote['read'], vote['pick']
            if frame not in key or read not in (1, 2, 3) or read in votes[frame] or (pick is not None and pick not in labels):
                raise ValueError(f'{root}: invalid or duplicate vote {vote}')
            if gate:
                message_id = vote.get('messageId')
                if not message_id or message_id in message_ids or vote.get('imageSha256') != hashes[frame] or not vote.get('model'):
                    raise ValueError(f'{root}: unverifiable vote for {frame}, read {read}')
                raw = vote.get('rawResponse')
                if not isinstance(raw, str):
                    raise ValueError(f'{root}: missing judge response for {frame}, read {read}')
                evidence, separator, answer = raw.strip().rpartition('|')
                answer = answer.strip()
                parsed_pick = answer if evidence and separator and answer in labels else None
                if parsed_pick != pick:
                    raise ValueError(f'{root}: recorded pick differs from response for {frame}, read {read}')
                if scoped and (vote['model'] != 'claude-opus-5-5' or vote.get('choicesSha256') != choices_digest
                               or vote.get('buildSha256') != capture['buildSha256']):
                    raise ValueError(f'{root}: wrong model, choice list, or build for {frame}, read {read}')
                message_ids.add(message_id)
                models.add(vote['model'])
            votes[frame][read] = labels[pick] if pick is not None else '<unparseable>'
        for frame, entry in key.items():
            scene_id, time = entry['id'], entry['t']
            if scene_id not in expected_scenes or time not in expected_times or time in results[scene_id]:
                raise ValueError(f'{root}: invalid or duplicate capture {entry}')
            picks = list(votes[frame].values())
            if len(picks) != 3:
                missing += 3 - len(picks)
                results[scene_id][time] = None
                continue
            results[scene_id][time] = picks

    passed = 0
    correct = 0
    judged = 0
    unanimous = 0
    correct_reads = 0
    total_reads = 0
    perfect = gate == 'unanimous'
    required = len(expected_times) * (3 if perfect else 1)
    for scene_id, frames in sorted(results.items()):
        ok = 0
        wrong = collections.Counter()
        complete = set(frames) == expected_times and all(picks is not None for picks in frames.values())
        for time, picks in sorted(frames.items()):
            if picks is None:
                continue
            judged += 1
            right = picks.count(scene_id)
            correct_reads += right
            total_reads += len(picks)
            unanimous += right == len(picks)
            ok += right if perfect else int(right >= 2)
            if right < len(picks):
                wrong.update(pick for pick in picks if pick != scene_id)
                label = 'DISSENT' if right >= 2 else 'MISS'
                print(f'  {label} {scene_id} t{time}: {", ".join(picks)}')
        correct += ok
        if not complete:
            print(f'INCOMPLETE {scene_id} ({ok}/{required} confirmed correct)')
        elif ok < required:
            print(f'FAIL {scene_id} {ok}/{required}, wrong votes: {dict(wrong)}')
        else:
            passed += 1
            print(f'PASS {scene_id} {ok}/{required}')
    if perfect:
        print(f'{passed}/{len(results)} scenes pass with all reads correct')
    else:
        print(f'{correct}/{judged} frames correct by majority, {passed}/{len(results)} scenes pass')
    print(f'{correct_reads}/{total_reads} individual reads correct, {unanimous}/{judged} frames unanimous')
    if missing:
        print(f'{missing} missing votes')
    if gate:
        if len(models) != 1:
            raise ValueError(f'Expected one fixed judge model, got {sorted(models)}')
        expected_frames = len(expected_scenes) * len(expected_times)
        complete = set(results) == expected_scenes and judged == expected_frames and not missing
        accepted = correct_reads == total_reads == expected_frames * 3 if gate == 'unanimous' else correct == expected_frames
        return 0 if complete and accepted else 1
    return 1 if missing or any(set(frames) != expected_times for frames in results.values()) else 0


if len(sys.argv) > 1:
    parser = argparse.ArgumentParser()
    gate = parser.add_mutually_exclusive_group()
    gate.add_argument('--require-perfect', dest='gate', action='store_const', const='unanimous',
                      help='Require all verified individual reads to be correct (900 by default, or 18 per selected scene)')
    gate.add_argument('--require-majority', dest='gate', action='store_const', const='majority',
                      help='Verify the historical majority rule for all 300 frames')
    parser.add_argument('rounds', nargs='+', type=Path)
    parser.add_argument('--scenes', help='Comma-separated scene IDs for a scoped perfect audit with frozen choices')
    parser.add_argument('--picker-sha256', help='Digest of the full picker snapshot supplied by the ASCII quality command')
    args = parser.parse_args()
    sys.exit(score_round(args.rounds, args.gate, args.scenes.split(',') if args.scenes is not None else None, args.picker_sha256))

# Historical one-vote baseline.
k=json.load(open('/tmp/final6b/key.json'))
S={'FC':'forbidden-city','TH':'temple-of-heaven','SP':'summer-palace','TS':'tiananmen-square','GW':'great-wall','XC':'xian-city-wall','TA':'terracotta-army','PY':'pingyao','PO':'potala-palace','MT':'mount-tai','MH':'mount-hua','ME':'mount-emei','HS':'huangshan','SH':'shaolin-temple','LE':'leshan-buddha','TT':'tian-tan-buddha','MG':'mogao-caves','LM':'longmen-grottoes','YG':'yungang-grottoes','CL':'crescent-lake','ZD':'zhangye-danxia','ZJ':'zhangjiajie','TM':'tianmen-mountain','LR':'li-river','3G':'three-gorges','TL':'tiger-leaping-gorge','SL':'shilin','JZ':'jiuzhaigou','HL':'huanglong','LJ':'longji-terraces','YY':'yuanyang-terraces','FT':'fujian-tulou','HC':'hongcun','LI':'lijiang','FH':'fenghuang','WZ':'wuzhen','WL':'west-lake','SZ':'suzhou-gardens','YU':'yu-garden','PA':'giant-panda-base','BD':'the-bund','LU':'lujiazui','VH':'victoria-harbour','VP':'victoria-peak','CT':'canton-tower','HY':'hongyadong','MC':'macau-st-pauls','DL':'shanghai-disneyland','GL':'gulangyu','YB':'yalong-bay'}
J={int(l.split(':')[0]):l.split(':')[1].strip() for l in open('/tmp/final6b/J.txt') if l.strip()}
res=collections.defaultdict(list)
for j,s in J.items():
    p=s.split(); assert len(p)==30,(j,len(p))
    for i,c in enumerate(p):
        n='f%03d.png'%((j-1)*30+i+1); res[k[n]['id'][6:]].append((S[c]==k[n]['id'][6:],S[c],k[n]['t'],n,k[n]['lum']))
tot=sum(len(v) for v in res.values()); ok=sum(x[0] for v in res.values() for x in v)
print('frames',tot,'correct',ok)
fails=[];passes=0
for t,v in sorted(res.items()):
    c=sum(x[0] for x in v)
    if len(v)<6 or c>=4: passes+=1
    else: fails.append((t,c,len(v),[(x[1],'t%d'%x[2]) for x in v if not x[0]]))
print('scenes passing (>=4 of 6):',passes,'of',len(res))
for f in fails: print(' FAIL',f)
print('--- 3 or fewer wrong-frames detail for scenes with 4-5/6:')
for t,v in sorted(res.items()):
    c=sum(x[0] for x in v)
    if 4<=c<6: print(' ',t,c,'/',len(v),[(x[1],'t%d'%x[2]) for x in v if not x[0]])
