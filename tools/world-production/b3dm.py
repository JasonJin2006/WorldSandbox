import json, math, struct
import DracoPy
import numpy as np
from pyproj import Transformer

def decode(source,origin):
    magic,version,size,ft,fb,bt,bb=struct.unpack_from('<4s6I',source)
    assert magic==b'b3dm' and version==1 and size==len(source)
    count=json.loads(source[28:28+ft])['BATCH_LENGTH']
    o=28+ft+fb
    props=json.loads(source[o:o+bt]); o+=bt+bb
    assert source[o:o+4]==b'glTF'
    length=struct.unpack_from('<I',source,o+12)[0]
    gltf=json.loads(source[o+20:o+20+length]); o+=28+length
    primitive,=gltf['meshes'][0]['primitives']
    draco=primitive['extensions']['KHR_draco_mesh_compression']
    view=gltf['bufferViews'][draco['bufferView']]; o+=view.get('byteOffset',0)
    mesh=DracoPy.decode(source[o:o+view['byteLength']])
    batch=next(a['data'].ravel() for a in mesh.attributes if a['unique_id']==draco['attributes']['_BATCHID'])
    assert np.all(batch[mesh.faces]==batch[mesh.faces[:,0],None])
    # Convert glTF Y-up to 3D Tiles Z-up before adding the ECEF RTC origin.
    xyz=mesh.points[:,[0,2,1]]*[1.,-1.,1.]+gltf['extensions']['CESIUM_RTC']['center']
    lon,lat,h=Transformer.from_crs(4978,4979,always_xy=True).transform(*xyz.T)
    project=Transformer.from_crs(4326,3857,always_xy=True)
    mx,my=project.transform(lon,lat); x0,y0=project.transform(*origin); scale=math.cos(math.radians(origin[1]))
    local=np.column_stack(((mx-x0)*scale,h,(y0-my)*scale))
    return props,mesh,batch,local,count,lon,lat,h
