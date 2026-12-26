"""Opt-in updater for unpacked Snoska test builds. Never modifies browser profiles."""
import argparse, hashlib, json, os, re, shutil, stat, tempfile, time, urllib.error, urllib.request, zipfile
from pathlib import Path
from urllib.parse import urlparse

ROOT=Path(__file__).resolve().parents[1]/'dist'
PROJECT='MKritskiy/Snoska'
API='https://api.github.com/repos/'+PROJECT+'/releases/latest'
MARKER='snoska-build.json'
LIMIT=170*1024*1024
NAMES=('chrome','firefox')

def require(ok,why):
    if not ok:raise ValueError(why)

def version(v):
    require(isinstance(v,str) and re.fullmatch(r'(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}',v),'Invalid release version')
    parts=tuple(map(int,v.split('.')))
    require(max(parts)<=65535,'Version out of range')
    return parts

def safe_origin(url):
    u=urlparse(url)
    return u.scheme=='https' and u.netloc in {'api.github.com','github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'}

class GitHubOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,url):
        require(safe_origin(url),'Unexpected release download host')
        return super().redirect_request(req,fp,code,msg,headers,url)

def get(url):
    require(safe_origin(url),'Unexpected release origin')
    return urllib.request.build_opener(GitHubOnly()).open(urllib.request.Request(url,headers={
        'User-Agent':'Snoska-local-update/1','Accept':'application/vnd.github+json' if url==API else 'application/octet-stream'
    }),timeout=90)

def download(asset,path):
    expected=asset.get('digest') or ''
    require(re.fullmatch('sha256:[a-f0-9]{64}',expected),'Missing GitHub asset digest')
    require(0<asset['size']<=LIMIT,'Unsafe download size')
    sha=hashlib.sha256()
    with get(asset['browser_download_url']) as response,path.open('xb') as f:
        while part:=response.read(1024*512):
            require(f.tell()+len(part)<=asset['size'],'Oversized download')
            f.write(part);sha.update(part)
    require(path.stat().st_size==asset['size'] and expected=='sha256:'+sha.hexdigest(),'Corrupt release')

def read(path):return json.loads(path.read_text('utf8'))

def inspect(folder,name):
    require(name in NAMES and folder.is_dir() and not folder.is_symlink(),'Unexpected install folder')
    marker=read(folder/MARKER)
    require(marker['project']==PROJECT and marker['channel']=='development' and marker['browser']==name,'Not a Snoska development directory')
    manifest=read(folder/'manifest.json')
    require(manifest.get('name')=='Сноска' and manifest['version']==marker['version'],'Mismatched extension manifest')
    if name=='firefox':
        require(manifest['browser_specific_settings']['gecko']['id']=='snoska@local.reader','Unexpected Firefox identifier')
    version(marker['version'])
    return marker

def extract(archive,dest):
    with zipfile.ZipFile(archive) as z:
        require(len(z.infolist())<=3000 and sum(i.file_size for i in z.infolist())<=LIMIT,'Archive limits exceeded')
        seen=set()
        for item in z.infolist():
            parts=item.filename.split('/')
            require(all(re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9._-]*',p) and not p.endswith('.') for p in parts),'Unsafe file name')
            require(not stat.S_ISLNK(item.external_attr>>16) and item.filename.lower() not in seen,'Links and duplicates are not accepted')
            seen.add(item.filename.lower())
            out=dest.joinpath(*parts)
            out.parent.mkdir(parents=True,exist_ok=True)
            with z.open(item) as src,out.open('xb') as f:shutil.copyfileobj(src,f)

def install(name,release,root=ROOT):
    require(name in NAMES,'Unknown browser')
    root=root.resolve()
    target=root/name
    require(target.resolve().parent==root and target.resolve()==target,'Unexpected target')
    old=inspect(target,name)
    tag=release.get('tag_name','')
    require(tag.startswith('v') and not release.get('prerelease') and not release.get('draft'),'Not a stable release')
    ver=tag[1:]
    if version(ver)<=version(old['version']):return 'already current'
    filename=f'Snoska-{name}-{ver}.zip'
    url=f'https://github.com/{PROJECT}/releases/download/{tag}/{filename}'
    asset=next((e for e in release['assets'] if e['name']==filename and e['browser_download_url']==url),None)
    require(asset,'Missing official asset '+filename)
    # Stage beside the running build. Roll back a failed swap without modifying the old files.
    with tempfile.TemporaryDirectory(dir=root,prefix='.stage-') as tmp:
        stage=Path(tmp)/'new';stage.mkdir()
        archive=Path(tmp)/'package.zip'
        download(asset,archive)
        extract(archive,stage)
        new=inspect(stage,name)
        require(new['version']==ver and new['origin']==old['origin'],'Server changed: install the new build explicitly')
        require((stage/'config.js').read_text('utf8')=='globalThis.SnoskaAPI='+json.dumps(old['origin'])+';','Unexpected API configuration')
        require(inspect(target,name)==old,'Local version changed during update')
        backup=root/('.previous-'+name+'-'+old['version']+'-'+str(time.time_ns()))
        os.replace(target,backup)
        try:os.replace(stage,target)
        except BaseException:
            os.replace(backup,target)
            raise
    return 'updated to '+ver

def check():
    try:
        with get(API) as response:release=json.loads(response.read(2*1024*1024))
    except urllib.error.HTTPError as error:
        if error.code==404:
            print('Waiting for the first stable release',flush=True);return
        raise
    errors=[]
    for name in NAMES:
        if not (ROOT/name/MARKER).exists():continue
        try:print(name,install(name,release),flush=True)
        except Exception as exc:errors.append(f'{name}: {exc}')
    if errors:raise RuntimeError(' | '.join(errors))

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--watch',action='store_true',help='Check GitHub Releases every six hours')
    args=parser.parse_args()
    while True:
        try:check();delay=21600
        except Exception as exc:
            if not args.watch:raise
            print('Update deferred:',exc,flush=True);delay=1800
        if not args.watch:break
        time.sleep(delay)
