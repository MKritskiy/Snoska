"""python extract.py path/to/data. Read the Russian Wiktionary XML dump without executing templates."""
import bz2, html, re, sys, json
import pymorphy3
from functools import lru_cache
from pathlib import Path
src=Path(sys.argv[1])
heading=re.compile(r'(?m)^=\s*\{\{-(ru|en)-(?:\|[^}]*)?\}\}\s*=\s*$',re.I)
valid=re.compile(r"[а-яёa-z ,!?'–\-’]+",re.I)
stop=re.compile(r'(?m)^=(?!=)')
meanings=re.compile(r'(?m)^={2,5}\s*Значени[ея]\s*={2,5}\s*\n((?:[^=\n][^\n]*\n|\n)*)',re.I)
tmpl=re.compile(r'\{\{[^{}]*\}\}')
link=re.compile(r'\[\[(?:[^\[\]]*?\|)?([^\[\]]+?)\]\]')
morph=pymorphy3.MorphAnalyzer()
@lru_cache(maxsize=40000)
def relation(base):
    if re.fullmatch('[а-яё-]+',base):
        for p in morph.parse(base):
            if p.tag.POS=='NOUN' and 'nomn' in p.tag:
                v=p.inflect({'datv'})
                if v:return 'Относящийся к '+v.word
    return 'Связанный с понятием «'+base+'»'
def expand(m):
    kind,rest=m.groups()
    rest=link.sub(r'\1',rest)
    base=next((x.strip() for x in rest.split('|') if '=' not in x and x.strip() not in ('','ru','1')),'')
    if not re.search('[а-яё]',base,re.I) or len(base)>90:return ' '
    if kind=='прич':return 'Причастие от глагола «'+base+'»'
    if kind=='отн':return 'Относящийся к '+base
    return relation(base)
def clean(s):
    s=re.split(r'\{\{\s*(?:пример|цитата|пример-англ|илл)[|}]|◆|<ref',s,flags=re.I)[0]
    s=re.sub(r'<!--.*?-->|<[^>]*>',' ',s)
    s=re.sub(r'\{\{(соотн|отн|прич)\.\|([^{}]+)\}\}',expand,s)
    s=re.sub(r'\{\{(?:trad|t|перевод|l|lang)\|(?:en|ru)\|([^|}]+)[^}]*\}\}',r'\1',s,flags=re.I)
    s=re.sub(r'\{\{(?:выдел|помета|сокр\.?)\|([^|}]+)\}\}',r'\1',s)
    for _ in range(4):
        if '{{' not in s:break
        s=tmpl.sub(' ',s)
    s=link.sub(r'\1',s).replace("''","").replace('\u2014','–').replace('\u0301','')
    s=re.sub(r'\s+([.,;])',r'\1',' '.join(s.split())).strip(' ·–.,;:?#!')
    if not s or re.search(r'[{}[\]|<>№]|https?:|значение не указано|неизвестно$|^см\.|^то же,? что$|^[-*…]+$|^w:',s,re.I):return ''
    return s
def pages(file):
    buf=b''
    while b:=file.read(2**20):
        *p,buf=(buf+b).split(b'</page>')
        yield from p
def read(p):
    if b'<ns>0</ns>' not in p:return
    t=p.partition(b'<title>')[2].partition(b'</title>')[0].decode()
    if len(t)>100 or not valid.fullmatch(t):return
    s=p.partition(b'xml:space="preserve">')[2].partition(b'</text>')[0].decode()
    for h in heading.finditer(s):
        lang=h[1].lower()
        if bool(re.search('[а-яё]',t,re.I))!=(lang=='ru'):continue
        end=stop.search(s,h.end())
        a=html.unescape(s[h.end():end.start() if end else None])+'\n'
        defs=[]
        for m in meanings.finditer(a):
            for d in re.findall(r'(?m)^#(?![*#:])\s*(.+)$',m[1]):
                d=clean(d)
                if d and len(d)<=400 and re.search('[а-яё]',d,re.I) and d not in defs:defs.append(d)
        trans=[]
        if lang=='ru':
            for tr in re.findall(r'(?m)^\s*\|\s*en\s*=\s*(.+)$',a):
                for v in re.split('[,;]',clean(tr)):
                    v=re.sub(r'\([^)]*\)','',v).strip()
                    if v and len(v)<=75 and re.fullmatch(r"[a-zA-Z '\-’]+",v) and v not in trans:trans.append(v)
        idiom=''
        if ' ' in t:
            if re.search(r'пословиц|поговорк|proverb|\|тип\s*=\s*п\s*(?:\||\n)',a[:800],re.I):idiom='Поговорка'
            elif re.search(r'\|тип\s*=\s*ф\s*(?:\||\n)|\{\{(?:фразеол|идиом)|фразеологизм[ ,.]',a[:780],re.I):idiom='Фразеологизм'
        if defs or trans:yield [t,defs[:8],trans[:9],idiom]
with bz2.open(src/'ruwiki.bz2') as file,(src/'wiki.jsonl').open('w',encoding='utf-8') as out:
    n=0
    for p in pages(file):
        for row in read(p):
            out.write(json.dumps(row,ensure_ascii=False)+'\n')
            n+=1
            if n%50000==0:print(n,flush=True)
    print(n)

