"""Offline KIYOVN XML signing with an RSA key on a PKCS#11 device."""
import argparse
import base64
import getpass
import hashlib
import os
import sys
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from lxml import etree as ET
from signxml import XMLVerifier, SignatureConfiguration, SignatureMethod, DigestAlgorithm

DS = "http://www.w3.org/2000/09/xmldsig#"
EXC = "http://www.w3.org/2001/10/xml-exc-c14n#"
NS = "{"+DS+"}"
RSA = SignatureMethod.RSA_SHA256
SHA = DigestAlgorithm.SHA256
ENV = DS + "enveloped-signature"


def require(valid):
    if not valid:
        raise ValueError("Invalid document or signature")


def read_xml(raw):
    require(0 < len(raw) <= 1048576)
    root = ET.fromstring(raw, ET.XMLParser(resolve_entities=False, no_network=True, load_dtd=False,
                                          recover=False, huge_tree=False))
    require(not root.getroottree().docinfo.doctype and root.getprevious() is None and root.getnext() is None)
    require(root.tag == "KIYOVN_HR" and root.attrib == {"version":"1"})
    require(not root.xpath("//comment()|//processing-instruction()"))
    return root


def canonical(node):
    return ET.tostring(node, method="c14n", exclusive=True, with_comments=False)


def b64(data):
    return base64.b64encode(data).decode("ascii")


def check_plain(root):
    require([x.tag for x in root] == ["company","partner","scope","ref","values"])
    require(root.findtext("scope") in ("D02","HSB"))
    require(all(not x.attrib and not len(x) for x in list(root)[:4]))
    require(not root[-1].attrib and len(root[-1])>0)
    require(all(not x.attrib and not len(x) and x.tag.isalnum() for x in root[-1]))
    require(len(set(x.tag for x in root[-1])) == len(root[-1]))


def verify(raw, expected, certificate):
    root = read_xml(raw)
    plain = read_xml(expected)
    check_plain(plain)
    require(len(root)==6 and root[-1].tag==NS+"Signature" and len(root.findall(".//"+NS+"Signature"))==1)
    signature = root[-1]
    info = signature.find(NS+"SignedInfo")
    ref = info.find(NS+"Reference")
    require(ref.get("URI") == "" and len(info.findall(NS+"Reference"))==1)
    require(info.find(NS+"CanonicalizationMethod").get("Algorithm")==EXC)
    require([x.get("Algorithm") for x in ref.find(NS+"Transforms")] == [ENV,EXC])
    require(signature.findtext(NS+"KeyInfo/"+NS+"X509Data/"+NS+"X509Certificate")==
            b64(certificate.public_bytes(serialization.Encoding.DER)))
    policy = SignatureConfiguration(location="./", expect_references=1, require_x509=True,
                                    signature_methods=frozenset([RSA]), digest_algorithms=frozenset([SHA]))
    result=XMLVerifier().verify(root,x509_cert=certificate,expect_config=policy)
    require(result.signed_xml is not None and canonical(result.signed_xml)==canonical(plain))
    root.remove(signature)
    require(canonical(root)==canonical(plain))


def sign(raw, certificate, sign_bytes):
    root=read_xml(raw)
    check_plain(root)
    pub=certificate.public_key()
    require(isinstance(pub,rsa.RSAPublicKey) and pub.key_size>=2048)
    sig=ET.Element(NS+"Signature",nsmap={"ds":DS})
    sub=ET.SubElement
    info=sub(sig,NS+"SignedInfo")
    sub(info,NS+"CanonicalizationMethod",Algorithm=EXC)
    sub(info,NS+"SignatureMethod",Algorithm=RSA.value)
    ref=sub(info,NS+"Reference",URI="")
    transforms=sub(ref,NS+"Transforms")
    for algorithm in [ENV,EXC]:
        sub(transforms,NS+"Transform",Algorithm=algorithm)
    sub(ref,NS+"DigestMethod",Algorithm=SHA.value)
    sub(ref,NS+"DigestValue").text=b64(hashlib.sha256(canonical(root)).digest())
    root.append(sig)
    sub(sig,NS+"SignatureValue").text=b64(sign_bytes(canonical(info)))
    data=sub(sub(sig,NS+"KeyInfo"),NS+"X509Data")
    sub(data,NS+"X509Certificate").text=b64(certificate.public_bytes(serialization.Encoding.DER))
    signed=ET.tostring(root,encoding="UTF-8",xml_declaration=True)
    verify(signed,raw,certificate)
    return signed


def device_sign(raw,cert,module,token,key_id,pin):
    import pkcs11
    library=pkcs11.lib(str(Path(module).resolve(strict=True)))
    device=library.get_token(token_label=token)
    with device.open(user_pin=pin) as session:
        key=session.get_key(object_class=pkcs11.ObjectClass.PRIVATE_KEY,key_type=pkcs11.KeyType.RSA,id=bytes.fromhex(key_id))
        return sign(raw,cert,lambda message:key.sign(message,mechanism=pkcs11.Mechanism.SHA256_RSA_PKCS))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=["sign","verify"])
    parser.add_argument("--input",type=Path,required=True)
    parser.add_argument("--cert",type=Path,required=True)
    parser.add_argument("--expected",type=Path)
    parser.add_argument("--output",type=Path)
    parser.add_argument("--module")
    parser.add_argument("--token")
    parser.add_argument("--id")
    args=parser.parse_args()
    cert=x509.load_pem_x509_certificate(args.cert.read_bytes())
    raw=args.input.read_bytes()
    if args.action=="verify":
        verify(raw,args.expected.read_bytes(),cert)
        return
    require(sys.stdin.isatty() and sys.stdout.isatty() and args.module and args.token and args.id and args.output)
    root=read_xml(raw)
    check_plain(root)
    print(ascii(ET.tostring(root,encoding="unicode")))
    print("SHA-256:",hashlib.sha256(raw).hexdigest())
    if input("Đã kiểm tra đúng hồ sơ? Nhập KY để xác nhận: ")!="KY":
        raise SystemExit(2)
    signed=device_sign(raw,cert,args.module,args.token,args.id,getpass.getpass("PIN thiết bị: "))
    with os.fdopen(os.open(args.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"wb") as f:
        f.write(signed)


if __name__=="__main__":
    try:
        main()
    except Exception as error:
        sys.exit("Không ký hoặc xác minh được XML ("+type(error).__name__+").")
