"""Lossless BDAE animation/geometry inventory from local user-supplied IPA.
No implicit UV interpretation, no claim of runtime reconstruction.
"""
import argparse, base64, collections, gzip, hashlib, io, json, struct, zipfile
from pathlib import Path
import numpy as np

def sha(b): return hashlib.sha256(b).hexdigest()
def b64(b): return base64.b64encode(b).decode('ascii')
class Bdae:
    def __init__(self,b):
        self.b=b
        if b[:6]!=b'BRES\xfe\xff' or self.u(12)!=len(b): raise ValueError('BRES header or length')
        self.r=self.u(28); self.span(self.r,0x74)
    def span(self,o,n):
        if o<0 or n<0 or o+n>len(self.b): raise ValueError('buffer bounds')
        return memoryview(self.b)[o:o+n]
    def u(self,o): return struct.unpack('<I',self.span(o,4))[0]
    def name(self,o):
        if not 0<o<len(self.b): raise ValueError('name pointer')
        e=self.b.find(b'\0',o,min(o+1024,len(self.b)))
        if e<0: raise ValueError('unterminated name')
        return self.b[o:e].decode('utf-8')
    def table(self,n,off,stride):
        self.span(off,n*stride); return range(off,off+n*stride,stride)
    def mesh(self,e,export=False):
        u=self.u; d=u(e+12); n=u(d+4); v=u(d+8); stride=u(v); c=u(v+4)
        if not n or not 1<=c<=32 or not 12<=stride<=256: raise ValueError('vertex descriptor')
        offsets=[u(p) for p in self.table(c,u(v+8),4)]; types=[u(p) for p in self.table(c,u(v+16),4)]; flags=[u(p) for p in self.table(c,u(v+24),4)]
        if offsets[0]!=0 or types[0]!=6 or len(set(offsets))!=c or any(o%4 or o>=stride for o in offsets): raise ValueError('position descriptor')
        widths={o:next((x-o for x in sorted(offsets) if x>o),stride-o) for o in offsets}
        if widths[0]!=12: raise ValueError('position width')
        raw=self.span(u(v+28),n*stride); pos=np.ndarray((n,3),dtype='<f4',buffer=raw,strides=(stride,4))
        if not np.isfinite(pos).all(): raise ValueError('nonfinite position')
        attrs=[]
        for o,t,f in zip(offsets,types,flags):
            a={'offset':o,'type':t,'flag':f,'bytes':widths[o]}
            if t==6:
                arr=np.ndarray((n,widths[o]//4),dtype='<f4',buffer=raw,offset=o,strides=(stride,4))
                if not np.isfinite(arr).all(): raise ValueError('nonfinite float attribute')
            attrs.append(a)
        groups=[]; tri=0
        for g in self.table(u(d+12),u(d+16),60):
            cnt=u(g+24); buf=self.span(u(g+28),2*cnt); ix=np.frombuffer(buf,dtype='<u2')
            if cnt!=3*u(g+8) or (cnt and int(ix.max())>=n): raise ValueError('triangle indices')
            group={'material':self.name(u(g+4)),'triangles':cnt//3,'index_sha256':sha(buf)}
            if export: group['indices_u16_le']=b64(buf)
            groups.append(group);tri+=cnt//3
        row={'status':'verified_triangle_buffers','vertices':n,'triangles':tri,'stride':stride,'attributes':attrs,'vertex_sha256':sha(raw),'bounds':[pos.min(0).tolist(),pos.max(0).tolist()],'groups':groups}
        if export: row['raw_vertices']=b64(raw)
        return row
    def tracks(self):
        u=self.u; r=self.r; tracks=[];clips=[]
        for q in self.table(u(r+16),u(r+20),36):
            d=u(q+8); n=u(d+4); v=u(d+16)
            if not n or not v or v%n: raise ValueError('animation cardinality')
            t=self.span(u(d+8),4*n); vals=self.span(u(d+20),4*v); ts=np.frombuffer(t,dtype='<i4');vs=np.frombuffer(vals,dtype='<f4')
            if not np.isfinite(vs).all() or (ts[1:]<ts[:-1]).any(): raise ValueError('animation nonfinite or time order')
            tracks.append({'name':self.name(u(q)),'keys':n,'components':v//n,'first':int(ts[0]),'last':int(ts[-1]),'sha256':sha(bytes(t)+bytes(vals)),'times_i32_le':b64(t),'values_f32_le':b64(vals)})
        for q in self.table(u(r+28),u(r+32),12):
            start,end=u(q+4),u(q+8)
            if end<start: raise ValueError('negative clip duration')
            clips.append({'name':self.name(u(q)),'start':start,'end':end})
        return tracks,clips

def main():
    ap=argparse.ArgumentParser();ap.add_argument('ipa',type=Path);ap.add_argument('--out',type=Path,default=Path(__file__).parent);a=ap.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    rows=[];animations=[];aux=[];stats=collections.Counter(); kinds=collections.Counter(); failures=[]
    with zipfile.ZipFile(a.ipa) as z:
      for packname in sorted(z.namelist()):
        if not packname.endswith('.pack'):continue
        with zipfile.ZipFile(io.BytesIO(z.read(packname))) as p:
          for f in sorted(p.namelist()):
            if not f.lower().endswith('.bdae'):continue
            b=p.read(f);name=Path(packname).stem+'/'+f;row={'path':name,'sha256':sha(b),'parts':[]};rows.append(row);stats['bdae_files']+=1
            try:
                x=Bdae(b);u=x.u;r=x.r
                for i,e in enumerate(x.table(u(r+0x4c),u(r+0x50),16)):
                    part={'index':i,'name':x.name(u(e)),'type':u(e+8)};row['parts'].append(part);stats['declared_parts']+=1
                    if part['type']!=0:
                        part['status']='non_triangle_record_pending';stats['non_triangle_pending']+=1;continue
                    try:
                        layout=u(u(u(e+12)+8)); ex=layout in (12,16,40) or any(t in part['name'].lower() for t in ('_ai','ai_','colision','collision','_col','col_','dummy'))
                        m=x.mesh(e,ex);part.update({k:v for k,v in m.items() if k!='raw_vertices' and k!='groups'});part['groups']=[{k:v for k,v in g.items() if k!='indices_u16_le'} for g in m['groups']];stats['triangular_buffers_verified']+=1;stats['vertices']+=m['vertices'];stats['triangles']+=m['triangles'];kinds[str([(q['offset'],q['type'],q['bytes']) for q in m['attributes']])]+=1
                        if ex:aux.append({'path':name,'part':part['name'],'index':i,**m})
                    except (ValueError,struct.error,UnicodeError) as e:part.update(status='unsupported',reason=str(e));stats['triangle_pending']+=1
                if u(r+16) or u(r+28):
                    stats['animation_files_declared']+=1
                    try:
                        tracks,clips=x.tracks();animations.append({'path':name,'sha256':row['sha256'],'tracks':tracks,'clips':clips});stats['animation_files_verified']+=1;stats['tracks']+=len(tracks);stats['clips']+=len(clips);stats['keys']+=sum(t['keys'] for t in tracks);row['animation']={'status':'verified_buffers','tracks':len(tracks),'clips':len(clips),'keys':sum(t['keys'] for t in tracks)}
                    except (ValueError,struct.error,UnicodeError) as e:row['animation']={'status':'unsupported','reason':str(e)};stats['animation_pending']+=1
            except (ValueError,struct.error,UnicodeError) as e:row['error']=str(e);stats['file_errors']+=1
    stats['auxiliary_candidates_exported']=len(aux)
    for filename,data in [('recovery50-animations.json.gz',animations),('recovery50-auxiliary.json.gz',aux)]:
        with gzip.open(a.out/filename,'wt',encoding='utf8') as f:json.dump(data,f,separators=(',',':'))
    report={'source_sha256':hashlib.file_digest(a.ipa.open('rb'),'sha256').hexdigest(),'summary':dict(stats),'layouts':dict(kinds),'files':rows,'note':'Buffer-level verification only. Auxiliary candidates not classified or placed in world. No UV semantics, curves, skeleton binding or runtime integration certified.'}
    (a.out/'recovery50-inventory.json').write_text(json.dumps(report,separators=(',',':'),ensure_ascii=False));print(json.dumps(stats,indent=2))
if __name__=='__main__':main()
