"""Convert the GPLv2+ StarDict data to an independent text dictionary. GPL-2.0-or-later."""
import re, struct, gzip, html
from pathlib import Path

def read_entries(root:Path,norm):
    idx=(root/'ushakov.idx').read_bytes()
    body=gzip.decompress((root/'ushakov.dict.dz').read_bytes())
    out={}
    pos=0
    while pos<len(idx):
        end=idx.index(0,pos)
        word=idx[pos:end].decode()
        start,size=struct.unpack_from('>II',idx,end+1)
        pos=end+9
        if not re.fullmatch('[а-яёА-ЯЁ -]+',word):continue
        k=norm(word)
        raw=body[start:start+size].decode()
        defs=[]
        for section in re.split(r'<k>.*?</k>',raw):
            text=html.unescape(re.sub('<[^>]+>',' ',section)).strip().replace('\u2014','–')
            if not text:continue
            # The first block before a numbered definition contains inflection and gender.
            parts=re.split(r'(?:^|\n)\s*\d{1,2}\.\s+',text)
            for x in (parts[1:] if len(parts)>1 else parts):
                x=' '.join(x.split())
                x=re.sub(r'^'+re.escape(word)+r'(?=,|\s)\s*[, ]*','',x,flags=re.I)
                x=re.sub(r'^.{0,36}?,\s+(?:м|ж|ср|мн|ая, ое|яя, ее)\.\s+', '',x)
                if len(x)<3:continue
                if len(x)>490:x=x[:487].rsplit(' ',1)[0].rstrip('.,;')+'…'
                if x not in defs:defs.append(x)
        if k and defs:out[k]=defs[:14]
    return out

