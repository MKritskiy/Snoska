"""Submit a ZIP to the existing Chrome Web Store listing. Called only by the gated store job."""
import json, os, re, time, urllib.request, urllib.parse
from pathlib import Path

API='https://chromewebstore.googleapis.com'

def request(url,body=None,token=None,content_type=None):
    headers={}
    if token:headers['Authorization']='Bearer '+token
    if content_type:headers['Content-Type']=content_type
    req=urllib.request.Request(url,body,headers)
    with urllib.request.urlopen(req,timeout=180) as r:
        return json.loads(r.read() or b'{}')

def submit(package):
    item=os.environ['CWS_EXTENSION_ID']
    publisher=os.environ['CWS_PUBLISHER_ID']
    if not re.fullmatch('[a-p]{32}',item) or not re.fullmatch('[a-zA-Z0-9_-]+',publisher):
        raise ValueError('Check Chrome extension and publisher IDs')
    if not package.is_file():raise FileNotFoundError(package)
    fields=dict(client_id=os.environ['CWS_CLIENT_ID'],client_secret=os.environ['CWS_CLIENT_SECRET'],
                refresh_token=os.environ['CWS_REFRESH_TOKEN'],grant_type='refresh_token')
    token=request('https://oauth2.googleapis.com/token',urllib.parse.urlencode(fields).encode())['access_token']
    path=f'/v2/publishers/{publisher}/items/{item}'
    result=request(API+'/upload'+path+':upload',package.read_bytes(),token,'application/zip')
    state=result.get('uploadState')
    for _ in range(36):
        if state!='IN_PROGRESS':break
        time.sleep(10)
        state=request(API+path+':fetchStatus',token=token).get('lastAsyncUploadState')
    if state!='SUCCEEDED':raise RuntimeError('Chrome upload incomplete. Inspect the Developer Dashboard.')
    request(API+path+':publish',b'',token)

if __name__=='__main__':
    root=Path(__file__).resolve().parents[1]
    version=(root/'VERSION').read_text('utf8').strip()
    submit(root/'dist/store'/f'Snoska-chrome-{version}.zip')
    print('Chrome Web Store accepted the submission for review.')

