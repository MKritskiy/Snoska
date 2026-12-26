"""Requires pymorphy3, pymorphy3-dicts-ru. Generate a compact inflection table."""
from pathlib import Path
import sys,pymorphy3
db=pymorphy3.MorphAnalyzer().dictionary
with (Path(sys.argv[1])/'forms.tsv').open('w',encoding='utf-8') as f:
    prev=''
    for word,tag,lemma,*_ in db.iter_known_words():
        if word==lemma or len(word)<3 or 'Name' in tag or 'Surn' in tag or 'Patr' in tag or 'Geox' in tag:continue
        row=word+'\t'+lemma
        if prev!=row:
            f.write(row+'\n')
            prev=row

