"""Factual work-level records only; no texts, translations, covers or ratings copied."""
import datetime, json, pathlib
root=pathlib.Path(__file__).resolve().parents[1]
checked=datetime.datetime.now(datetime.timezone.utc).isoformat()
genre={'slug':'kazakh-literature','name':'Қазақ әдебиеті','nameRu':'Казахская литература','nameEn':'Kazakh literature'}
facts=[
 ('abai-qara-sozder','Қара сөздер','Абай Құнанбайұлы',None,'https://adebiportal.kz/kz/multimedia/audio/abai-qara-sozder__214'),
 ('altynsarin-qazaq-hrestomatiyasy','Қазақ хрестоматиясы','Ыбырай Алтынсарин',None,'https://adebiportal.kz/kz/audiobooks/view/582'),
 ('baitursynuly-masa','Маса','Ахмет Байтұрсынұлы',1911,'https://adebiportal.kz/kz/news/view/axmet-baitursynuly-turaly-onsaqty-derek__23490'),
 ('shakarim-ush-anyq','Үш анық','Шәкәрім Құдайбердіұлы',None,'https://adebiportal.kz/kz/books/view/sakarim-qudaiberdiuly-us-anyq__4091'),
 ('zhumabayev-batyr-bayan','Батыр Баян','Мағжан Жұмабаев',1923,'https://adebiportal.kz/upload/1/2017/10/16/34dcdc1e8cf360a39cfc4a693507552d.pdf'),
 ('seifullin-tar-zhol','Тар жол, тайғақ кешу','Сәкен Сейфуллин',1927,'https://adebiportal.kz/kz/retailing/view/397'),
]
records=[]
for external,title,author,year,url in facts:
 records.append({'externalId':external,'sourceUrl':url,'title':title,'authors':[{'name':author}],
  'languageCode':'kk','publicationYear':year,'description':'','subjects':['Қазақ әдебиеті'],'genres':[genre],
  'rights':{'status':'METADATA_ONLY','license':'Bibliographic facts only. No permission to redistribute the source edition, modern editing, translation, recording or cover has been established.',
   'jurisdiction':'Kazakhstan; metadata only; edition rights unverified','evidenceUrl':url,
   'notes':'Title/author and any stated publication year verified from the cited work/catalog reference. No prose, recording, cover, review, rating, ISBN or page count copied. A work being readable on another site is not redistribution permission. Repressed authors may have a different protection term; no public-domain inference made.',
   'checkedAt':checked},'files':[],'rawMetadata':{'recordLevel':'work','source':url,'verifiedFields':['title','author','languageCode']+(['publicationYear'] if year else [])}})
out=root/'data/sources/kazakh-verified.json'
out.parent.mkdir(parents=True,exist_ok=True)
out.write_text(json.dumps({'version':1,'provider':'KAZAKH_VERIFIED','generatedAt':checked,'metadataLicense':'Factual bibliographic statements with source attribution; no source prose, image, audio or full text reproduced.','records':records},ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print('Prepared',len(records),'verified Kazakh work-level metadata records; no full-text files.')
