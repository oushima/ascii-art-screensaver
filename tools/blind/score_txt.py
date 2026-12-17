import json,re,collections,sys
d=sys.argv[1]
k=json.load(open(f'{d}/key.json'))
slug={'Forbidden City':'forbidden-city','Temple of Heaven':'temple-of-heaven','Summer Palace':'summer-palace','Tiananmen Square':'tiananmen-square','Great Wall':'great-wall',"Xi'an City Wall":'xian-city-wall','Terracotta Army':'terracotta-army','Pingyao Ancient City':'pingyao','Potala Palace':'potala-palace','Mount Tai':'mount-tai','Mount Hua':'mount-hua','Mount Emei':'mount-emei','Huangshan':'huangshan','Shaolin Temple':'shaolin-temple','Leshan Giant Buddha':'leshan-buddha','Tian Tan Buddha':'tian-tan-buddha','Mogao Caves':'mogao-caves','Longmen Grottoes':'longmen-grottoes','Yungang Grottoes':'yungang-grottoes','Crescent Lake and Mingsha Dunes':'crescent-lake','Zhangye Danxia':'zhangye-danxia','Zhangjiajie':'zhangjiajie','Tianmen Mountain':'tianmen-mountain','Li River':'li-river','Three Gorges':'three-gorges','Tiger Leaping Gorge':'tiger-leaping-gorge','Shilin Stone Forest':'shilin','Jiuzhaigou':'jiuzhaigou','Huanglong':'huanglong','Longji Rice Terraces':'longji-terraces','Yuanyang Terraces':'yuanyang-terraces','Fujian Tulou':'fujian-tulou','Hongcun':'hongcun','Lijiang Old Town':'lijiang','Fenghuang':'fenghuang','Wuzhen':'wuzhen','West Lake':'west-lake','Suzhou Gardens':'suzhou-gardens','Yu Garden':'yu-garden','Giant Panda Base':'giant-panda-base','The Bund':'the-bund','Lujiazui':'lujiazui','Victoria Harbour':'victoria-harbour','Victoria Peak':'victoria-peak','Canton Tower':'canton-tower','Hongyadong':'hongyadong',"St Paul's, Macau":'macau-st-pauls','Shanghai Disneyland':'shanghai-disneyland','Gulangyu':'gulangyu','Yalong Bay':'yalong-bay'}
res=collections.defaultdict(list)
for j in range(1,6):
    for line in open(f'{d}/j{j}.txt'):
        m=re.match(r"(img\d+) \| pick: (.+?) \| second: (.+?)( \||$)",line.strip())
        if not m: continue
        n=m.group(1)+'.png'; truth=k[n]['id'][6:]
        res[truth].append((slug.get(m.group(2),'?')==truth, slug.get(m.group(3),'?')==truth, m.group(2), m.group(3), k[n]['t'], n))
ok=0; tot=0; both=0
for t,v in sorted(res.items()):
    hits=sum(x[0] for x in v); ok+=hits; tot+=len(v)
    if hits<len(v): print(f"{t:22} {hits}/{len(v)}", [(x[5],x[2],'2nd:'+x[3]) for x in v if not x[0]])
print('top-1',ok,'of',tot, ' scenes with both right:', sum(1 for v in res.values() if all(x[0] for x in v)),'of',len(res))
