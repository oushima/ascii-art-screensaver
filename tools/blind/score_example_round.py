import json,collections
k=json.load(open('/tmp/final6/key.json'))
S={'FC':'forbidden-city','TH':'temple-of-heaven','SP':'summer-palace','TS':'tiananmen-square','GW':'great-wall','XC':'xian-city-wall','TA':'terracotta-army','PY':'pingyao','PO':'potala-palace','MT':'mount-tai','MH':'mount-hua','ME':'mount-emei','HS':'huangshan','SH':'shaolin-temple','LE':'leshan-buddha','TT':'tian-tan-buddha','MG':'mogao-caves','LM':'longmen-grottoes','YG':'yungang-grottoes','CL':'crescent-lake','ZD':'zhangye-danxia','ZJ':'zhangjiajie','TM':'tianmen-mountain','LR':'li-river','3G':'three-gorges','TL':'tiger-leaping-gorge','SL':'shilin','JZ':'jiuzhaigou','HL':'huanglong','LJ':'longji-terraces','YY':'yuanyang-terraces','FT':'fujian-tulou','HC':'hongcun','LI':'lijiang','FH':'fenghuang','WZ':'wuzhen','WL':'west-lake','SZ':'suzhou-gardens','YU':'yu-garden','PA':'giant-panda-base','BD':'the-bund','LU':'lujiazui','VH':'victoria-harbour','VP':'victoria-peak','CT':'canton-tower','HY':'hongyadong','MC':'macau-st-pauls','DL':'shanghai-disneyland','GL':'gulangyu','YB':'yalong-bay'}
J={
1:"LM BD BD YY YY PO GW FC HY JZ HY LI LI ZJ LU PO CT FH BD SZ GW ME FC ZD LU TH TM ZD TM BD",
2:"TS TH PO MG TL TL TA TA LE LI BD HS PY TA TA LR LJ WL FT TH HY FC TA 3G CT VH HY MH LU MT",
3:"FC FH PY LI SZ LR GW FH VP CT DL SP PO ME WL SH GW BD 3G 3G TS ME SP ME PO PA YU TS TS LJ",
4:"LR VH JZ HY LE PO PO TL SP VP FC ZD WZ YB CT TA HS MG LJ MT WL HS SP PY LI TH ZD XC MH LU",
5:"FC MH PO FT BD GL GW HS VH MC SP GL CT PO PY PY LR TL TL MH TA ZJ ZD LE LR MC ZJ LE DL XC",
6:"ZJ PA SZ ZD LI MC XC HL MT YY SP MG WL YU VH MG TA TL DL VH HY BD SP LU DL LE WZ CT TS ZJ",
7:"FT LE GW SP MH YB ZD PO DL GL TA SZ LE YY GL PY VH LU YU FC MC VP HY JZ JZ CT WL TH TS PA",
8:"MH PO LR MT XC YB SP TA TH CL MC XC YY VH LJ BD HY CL MH MC WL YY TT LR YB BD PY HL GW CL",
9:"WL ZJ PA YU TS WL FH LE LE ZJ PA GL PA VH GL MH YU GL YU ZD JZ ZJ TH HL VP HC YB CL MT VH",
10:"HL TH LJ LI MH PA XC XC LU SL VP SP PO TL ZJ HC WL DL HL LE HC SL VH WZ HC BD 3G MH FH SH",
}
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
