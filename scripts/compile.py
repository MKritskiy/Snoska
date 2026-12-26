"""Build the offline dictionaries. All inputs are treated strictly as data."""
from pathlib import Path
import collections, gzip, re, json, tarfile, sys, unicodedata, xml.etree.ElementTree as ET
src=Path(sys.argv[1])
here=Path(__file__).resolve().parent
data=here.parent/'extension/data'
data.mkdir(exist_ok=True,parents=True)
def norm(s):
    s=unicodedata.normalize('NFC',s).lower().replace('ё','е').replace('\u0301','').replace('’',"'")
    return ' '.join(re.findall(r"[а-яa-z]+(?:[-'][а-яa-z]+)*",s))
def bucket(k):
    h=0
    for ch in k[:4]:
        h=h*31+ord(ch)
    return h%256
def packed(name,d):
    with open(data/(name+'.json.gz'),'wb') as f:
        f.write(gzip.compress(json.dumps(d,ensure_ascii=False,separators=(',',':'),sort_keys=True).encode(),compresslevel=5,mtime=0))
def write(prefix,rows):
    groups=[{} for _ in range(256)]
    for k,v in rows.items():groups[bucket(k)][k]=v
    for i,group in enumerate(groups):packed(prefix+str(i),group)
def merge(row,key,values):
    a=row.get(key,[])
    for v in values:
        if v and v not in a:a.append(v)
    if a:row[key]=a[:12]
book={}
phrases={}
forms={}
for line in open(src/'wiki.jsonl',encoding='utf-8'):
    title,defs,translations,kind=json.loads(line)
    k=norm(title)
    if not k:continue
    row=book.setdefault(k,{})
    if title==title.lower() and row.get('t',k)!=row.get('t',k).lower():row.clear()
    if 't' not in row:row['t']=title
    merge(row,'w',defs)
    merge(row,'p',translations)
    if ' ' in k and len(k.split())<=14 and defs:
        phrases[k]=kind or 'Сочетание'
for lang in ['eng-rus','rus-eng']:
    with tarfile.open(src/(lang+'.tar.xz')) as file:
        raw=file.extractfile(lang+'/'+lang+'.tei')
        for _,e in ET.iterparse(raw):
            if not e.tag.endswith('}entry'):continue
            t=e.findtext('./{*}form/{*}orth','')
            k=norm(t)
            if k and len(k)<=100 and re.fullmatch(r"[a-zа-яё́ ,.'’\-]+",t.lower()):
                quotes=[''.join(x.itertext()).replace('\u2014','–').strip() for x in e.findall('.//{*}cit[@type="trans"]/{*}quote')]
                quotes=[x for x in quotes if 0<len(x)<120]
                if quotes:
                    row=book.setdefault(k,{'t':t})
                    merge(row,'p',quotes)
            e.clear()
for line in open(src/'dal.sql',encoding='utf-8'):
    m=re.match(r"INSERT INTO word VALUES\((?:null|\d+),\d+,'([^']+)','(.*)','.',(?:null|\d+)\);",line,re.I)
    if not m:continue
    k=norm(m[1])
    if not k:continue
    d=' '.join(m[2].replace("''","'").replace('\u2014','–').split()).split('|')[0].strip()
    if not d or len(d)<10:continue
    if len(d)>430:d=d[:426].rsplit(' ',1)[0].rstrip('.,;')+'…'
    row=book.setdefault(k,{'t':m[1].lower()})
    if 'd' not in row:row['d']=d
for line in (here/'compact.txt').read_text('utf-8').splitlines():
    if not line.strip():continue
    name,aliases,pos,tr,meaning=line.split('|')
    k=norm(name)
    row=book.setdefault(k,{'t':name.replace('\u0301','')})
    row['b']=[name,pos,meaning]
    if tr:row['p']=list(dict.fromkeys(tr.split(', ')+row.get('p',[])))[:12]
    for v in aliases.split():
        if norm(v)!=k:forms[norm(v)]=k
for line in (here/'expressions.txt').read_text('utf-8').splitlines():
    if not line.strip():continue
    a,b,meaning,*kind=line.split('|')
    for t,tr in ((a,b),(b,a)):
        k=norm(t)
        phrases[k]=kind[0] if kind else 'Фразеологизм'
        row=book.setdefault(k,{'t':t})
        row['i']=[t,tr,meaning]
        row['p']=list(dict.fromkeys([tr]+row.get('p',[])))[:9]
from ushakov import read_entries
ushakov=read_entries(here/'ushakov_source',norm)
write('u',ushakov)
# Store the lemma even if the corresponding article is missing. Prefer a known
# headword when the same spelling occurs in several paradigms.
fallback={}
for line in open(src/'forms.tsv',encoding='utf-8'):
    word,lemma=line.rstrip().replace('ё','е').split('\t')
    if word in forms or word in book or word in ushakov:continue
    if lemma in book or lemma in ushakov:
        forms[word]=lemma
    elif re.fullmatch('[а-я-]+',word):fallback.setdefault(word,lemma)
for k,v in fallback.items():forms.setdefault(k,v)
print('Forms',len(forms),flush=True)
write('m',forms)
write('d',book)
packed('expressions',phrases)
stats={'entries':len(book.keys()|ushakov.keys()),'base':len(book),'ushakov':len(ushakov),'expressions':len(phrases),'forms':len(forms)}
for field in ('w','d','p','b','i'):stats[field]=sum(field in v for v in book.values())
print(stats)
(data/'index.json').write_text(json.dumps(stats),encoding='utf-8')


