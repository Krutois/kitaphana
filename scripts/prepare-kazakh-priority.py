"""Bibliographic facts only; no source prose, protected full texts or covers copied."""
import datetime, json, pathlib
root=pathlib.Path(__file__).resolve().parents[1]
now=datetime.datetime.now(datetime.timezone.utc).isoformat()
facts=[
('dulatuly-baqytsyz-zhamal','Бақытсыз Жамал','Міржақып Дулатұлы','https://adebiportal.kz/kz/retailing/view/387','Жамалдың тағдыры мен әйел теңдігі мәселесін баяндайтын роман.',['novels']),
('dulatuly-oyan-qazaq','Оян, қазақ!','Міржақып Дулатұлы','https://nabrk.kz/FileStore/dataFiles/d1/db/1640465/content/full.pdf','Ағартушылық пен ұлттық сананы ояту тақырыбындағы өлеңдер жинағы.',['poetry']),
('toraygyrov-qamar-sulu','Қамар сұлу','Сұлтанмахмұт Торайғыров','https://adebiportal.kz/kz/news/view/aiel-tendigi-taqyrybyndagy-tungys-roman__10001040','Қамардың тағдыры арқылы әлеуметтік теңсіздікті суреттейтін роман.',['novels']),
('aimauytov-aqbilek','Ақбілек','Жүсіпбек Аймауытов','https://adebiportal.kz/kz/retailing/view/346','Ақбілек бейнесі мен оның өмір жолын арқау еткен роман.',['novels']),
('auezov-abai-zholy','Абай жолы','Мұхтар Әуезов','https://adebiportal.kz/kz/audiobooks/view/171','Абайдың өмірі мен қазақ қоғамын бейнелейтін роман-эпопея.',['novels','history']),
('soqpaqbaev-menin-atym-qozha','Менің атым Қожа','Бердібек Соқпақбаев','https://atyrau-edu.kz/index.php/fund/show/a62c2eda-8429-4c13-b768-ce69fc8bda45','Қожа есімді оқушының өмірі мен мінезін баяндайтын балаларға арналған повесть.',['children']),
('esenberlin-koshpendiler','Көшпенділер','Ілияс Есенберлин','https://adebiportal.kz/kz/100kitap/iliias-esenberlin-koshpendiler','Қазақ тарихын арқау еткен тарихи романдар трилогиясы.',['novels','history']),
('muratbekov-zhusan-iisi','Жусан иісі','Сайын Мұратбеков','https://adebiportal.kz/kz/multimedia/audio/sayyn-muratbekov-zhusan-iysy__317','Соғыс жылдарындағы ауыл балалары мен Аянның тағдырын суреттейтін шығарма.',['stories']),
]
labels={'classics':('Қазақ классикасы','Казахская классика','Kazakh classics'),'novels':('Романдар','Романы','Novels'),'stories':('Әңгімелер','Рассказы','Stories'),'poetry':('Поэзия','Поэзия','Poetry'),'history':('Тарихи шығармалар','Исторические произведения','Historical works'),'children':('Балалар әдебиеті','Детская литература','Children’s literature'),'philosophy':('Философия','Философия','Philosophy')}
records=[]
for eid,title,author,url,description,categories in facts:
 genres=[{'slug':'kazakh-literature','name':'Қазақ әдебиеті','nameRu':'Казахская литература','nameEn':'Kazakh literature'}]
 for category in ['classics']+categories:
  kk,ru,en=labels[category]; genres.append({'slug':'kazakh-'+category,'name':kk,'nameRu':ru,'nameEn':en})
 records.append({'externalId':eid,'title':title,'authors':[{'name':author}],'sourceUrl':url,'languageCode':'kk','publicationYear':None,'description':description,'genres':genres,'files':[],
 'rights':{'status':'METADATA_ONLY','license':'Factual bibliographic metadata only. Full-text, edition, translation, recording and cover redistribution rights have not been established.','jurisdiction':'Kazakhstan; metadata only','evidenceUrl':url,'notes':'No full text or source description copied. Description is a short original catalog annotation. A site offering reading does not grant redistribution rights. Repressed/posthumously rehabilitated authors require separate term review.','checkedAt':now},'rawMetadata':{'recordLevel':'work','source':url,'verifiedFields':['title','author','languageCode'],'annotation':'Original factual catalog annotation, not a quotation or literary text.'}})
payload={'version':1,'provider':'KAZAKH_VERIFIED','generatedAt':now,'metadataLicense':'Factual metadata with attribution; original short annotations; no protected source prose copied.','records':records}
out=root/'data/sources/kazakh-priority-metadata.json'
if out.exists(): raise SystemExit('Snapshot already exists; preserve pinned bytes')
out.write_text(json.dumps(payload,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(out.relative_to(root),len(records),'metadata-only records')
