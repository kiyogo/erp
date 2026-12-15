// Temporary synthetic CA and signer. All private material stays in a private test directory.
import {execFileSync} from 'node:child_process';
import {writeFileSync,readFileSync,mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {X509Certificate} from 'node:crypto';
export function authority(parent){
  const dir=mkdtempSync(join(parent,'ca-'));
  const run=(args,input)=>execFileSync('openssl',args.split(' '),{cwd:dir,input,stdio:['pipe','pipe','pipe']});
  const put=(file,value)=>writeFileSync(join(dir,file),value,{mode:0o600});
  put('index','');put('serial','1001\n');
  put('ca.cnf',`[ca]
default_ca=local
[local]
database=index
new_certs_dir=.
certificate=root.pem
private_key=root.key
serial=serial
default_md=sha256
default_days=2
default_crl_days=1
policy=policy
x509_extensions=leaf
[policy]
commonName=supplied
[leaf]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
`);
  run('req -new -x509 -newkey rsa:2048 -nodes -keyout root.key -out root.pem -days 2 -subj /CN=DemoCA -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign');
  run('req -new -newkey rsa:2048 -nodes -keyout leaf.key -out leaf.csr -subj /CN=DemoSigner');
  run('ca -config ca.cnf -batch -in leaf.csr -out leaf.pem -notext');
  const crl=()=>run('ca -config ca.cnf -gencrl -out crl.pem');
  crl();
  const signerFile=join(dir,'leaf.pem');
  return {policy:{caFile:join(dir,'root.pem'),signerFile,crlFile:join(dir,'crl.pem'),
      signerSha256:new X509Certificate(readFileSync(signerFile)).fingerprint256.replaceAll(':','')},
    sign:input=>run('cms -sign -signer leaf.pem -inkey leaf.key -binary -nodetach -md sha256 -outform DER',input),
    revoke:()=>{run('ca -config ca.cnf -revoke leaf.pem');crl();}};
}
