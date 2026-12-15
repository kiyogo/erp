"""One pass over trusted, job-specific local mailboxes. No remote login or URL fetching."""
import argparse
import base64
import hashlib
import hmac
import http.client
import json
import os
import re
import stat
import time
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser
from pathlib import Path


class Lines(HTMLParser):
    def __init__(self):
        super().__init__()
        self.chunks=[]
        self.ignore=0

    def handle_starttag(self, tag, attrs):
        if tag in ('script','style','head'):
            self.ignore+=1
        if tag in ('tr','br','div','p','li'):
            self.chunks.append('\n')
        elif tag in ('td','th'):
            self.chunks.append(' ')

    def handle_endtag(self, tag):
        if tag in ('script','style','head') and self.ignore:
            self.ignore-=1
        if tag in ('tr','div','p','li'):
            self.chunks.append('\n')

    def handle_data(self, data):
        if not self.ignore:
            self.chunks.append(data)


def extract(lines, labels):
    values=set()
    for line in lines:
        label,sep,value=line.partition(':')
        if sep and label.strip().casefold() in labels and value.strip():
            values.add(value.strip())
    if len(values)>1:
        raise ValueError('ambiguous')
    return next(iter(values),'')


def parse_application(raw,route,company):
    msg=BytesParser(policy=policy.default).parsebytes(raw)
    if msg.defects or len(msg.get_all('from',[]))!=1 or len(msg['from'].addresses)!=1:
        raise ValueError('sender')
    sender=msg['from'].addresses[0].addr_spec.casefold()
    if sender!=route['sender'].casefold():
        raise ValueError('sender')
    body=msg.get_body(preferencelist=('plain','html'))
    if not body:
        raise ValueError('body')
    text=body.get_content()
    if body.get_content_type()=='text/html':
        parser=Lines()
        parser.feed(text)
        parser.close()
        text=''.join(parser.chunks)
    lines=[' '.join(x.split()) for x in text.splitlines()]
    # The configured statement must be present as a complete line, never inferred.
    if not route.get('consentLine') or route['consentLine'] not in lines:
        raise ValueError('consent')
    name=extract(lines,{'họ và tên','họ tên','ứng viên','tên ứng viên','candidate name','full name','applicant name','name'})
    email=extract(lines,{'email','email ứng viên','candidate email','email address','e-mail'}).lower()
    phone=extract(lines,{'điện thoại','số điện thoại','phone','phone number','mobile'})
    if not name or not re.fullmatch(r'[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+',email) or email==sender:
        raise ValueError('identity')
    files=[p for p in msg.walk() if p.get_filename() and Path(p.get_filename()).suffix.lower() in {'.doc','.docx','.pdf'}]
    if len(files)!=1:
        raise ValueError('attachment')
    cv=files[0].get_payload(decode=True)
    suffix=Path(files[0].get_filename()).suffix.lower()
    if not cv or len(cv)>10485760 or not cv.startswith({'.pdf':b'%PDF-','.docx':b'PK\x03\x04','.doc':bytes.fromhex('d0cf11e0a1b11ae1')}[suffix]):
        raise ValueError('invalid_file')
    event=hashlib.sha256(json.dumps([route['partner'],route['job'],email,hashlib.sha256(cv).hexdigest()]).encode()).hexdigest()
    return dict(company=company,event=event,job=route['job'],name=name,email=email,phone=phone,
                dataConsent=True,talentPoolConsent=False,message=route['source']+' · email',
                cv=dict(name='CV'+suffix,contentBase64=base64.b64encode(cv).decode()))


def submit(config,route,payload):
    path='/api/v1/hr-bridge/apply/'+route['partner']
    timestamp=str(int(time.time()))
    raw=json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode()
    mac=hmac.new(config['partners'][route['partner']]['secret'].encode(),
                 (timestamp+'\n'+path+'\n').encode()+raw,hashlib.sha256).hexdigest()
    conn=http.client.HTTPConnection('127.0.0.1',config.get('port',9187),timeout=35)
    try:
        conn.request('POST',path,raw,{'Content-Type':'application/json','X-HR-Time':timestamp,'X-HR-Signature':mac})
        response=conn.getresponse()
        data=json.loads(response.read(8192))
        if response.status==200 and data.get('state')=='imported' and data.get('ref'):
            return 'accepted'
        return 'retry' if response.status==429 else 'review'
    finally:
        conn.close()


def process(config):
    summary={'accepted':0,'review':0,'retry':0}
    seen=set()
    for route in config['mailboxes']:
        partner=config['partners'][route['partner']]
        folder=Path(route['folder']).resolve(strict=True)
        if (route['source'] not in ('VietnamWorks','CareerViet') or partner.get('protocol') or partner['type']!='cv'
            or route['job'] not in partner['jobs'] or not re.fullmatch(r'[\w.:-]+',route['partner'],re.ASCII)
            or folder in seen or route.get('authenticatedDelivery') is not True):
            raise ValueError('Check trusted mailbox configuration')
        seen.add(folder)
        for sub in ['new','processing','review','accepted']:
            d=folder/sub
            d.mkdir(exist_ok=True,mode=0o700)
            if d.is_symlink() or d.stat().st_mode & 0o022:
                raise ValueError('Unsafe mail directory')
        for item in (folder/'new').iterdir():
            if item.is_symlink() or not item.is_file() or item.name.startswith('.'):
                continue
            work=folder/'processing'/os.urandom(16).hex()
            try:
                item.rename(work)
            except FileNotFoundError:
                continue
            result='review'
            try:
                with os.fdopen(os.open(work,os.O_RDONLY|os.O_NOFOLLOW),'rb') as handle:
                    meta=os.fstat(handle.fileno())
                    if not stat.S_ISREG(meta.st_mode) or meta.st_size>16*1024*1024:
                        raise ValueError('size')
                    payload=parse_application(handle.read(),route,config['company'])
                result=submit(config,route,payload)
            except (OSError,ValueError,TypeError,LookupError,http.client.HTTPException):
                result='review'
            work.rename(folder/('new' if result=='retry' else result)/work.name)
            summary[result]+=1
    return summary


if __name__=='__main__':
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument('config',type=Path)
    args=parser.parse_args()
    if args.config.stat().st_mode & 0o077:
        raise SystemExit('Config file must be private')
    print(json.dumps(process(json.loads(args.config.read_text(encoding='utf8')))))
