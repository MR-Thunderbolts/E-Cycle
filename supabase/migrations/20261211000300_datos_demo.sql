-- Datos de la demo. Puntos = puntos reales del prototipo (sur de la RM). Comercios = ejemplo.
-- Carga base: solo La Florida tiene el valor de ejemplo del prototipo (1.080 de 1.500 kg); el resto parte en 0.
insert into public.categorias (id,nombre,puntos_por_unidad,kg_promedio,icono,en_punto,destino,dato_educativo) values
 ('celulares','Celulares',150,0.2,'smartphone',true,'Reacondicionar si funciona; si no, recuperar oro, cobre y plata','Un celular tiene cerca de 0,03 g de oro y 9 g de cobre. Recuperarlos evita abrir roca nueva en una mina.'),
 ('baterias','Baterías',50,0.05,'battery_full',true,'Separar y enviar a recuperación de litio y cobalto','El litio de una batería se puede recuperar y volver a usar. Si va a la basura, puede incendiarse en el camión.'),
 ('laptops','Notebooks',300,2.2,'laptop_mac',true,'Reacondicionar (ej. Chilenter) o recuperar metales de la placa','Una placa de notebook concentra más oro por kilo que muchas vetas que se explotan en Chile.'),
 ('cables','Cables',20,0.15,'electrical_services',true,'Granular para separar cobre y plástico','Un kilo de cables tiene alrededor de 400 g de cobre, el mismo metal que sale de Chuquicamata.'),
 ('pantallas','Televisores o monitores',480,8,'tv',false,'Desarmar: vidrio, plásticos, placas y, en equipos antiguos, gases o plomo','Las pantallas antiguas tienen plomo en el vidrio: en un relleno sanitario puede llegar a las napas.'),
 ('computadores','Computadores de escritorio',420,7,'desktop_windows',false,'Reacondicionar o recuperar metales de placa y fuente','La placa madre de un computador es la pieza con más valor por kilo de todo el equipo.'),
 ('electro_pequenos','Electrodomésticos pequeños',180,3,'blender',false,'Desarmar: motor (cobre), plásticos y placa','El motor de un hervidor o secador tiene cobre que se puede recuperar entero.'),
 ('electro_grandes','Electrodomésticos grandes',2700,45,'kitchen',false,'Retirar gases refrigerantes y recuperar acero y cobre','Un refrigerador viejo tiene gases que dañan la capa de ozono si se rompe en un vertedero.');

insert into public.puntos (id,nombre,direccion,comuna,tipo,horario,comunitario) values
  ('4','Dir. de Medio Ambiente La Florida','Calle 3 N° 10050, La Florida','La Florida','Punto municipal',array['Lunes a jueves: 08:30 a 17:30','Viernes: 08:30 a 16:00','Sábado: 08:30 a 14:00']::text[],true),
  ('3','Dir. de Tránsito La Florida','Av. Vicuña Mackenna 10777, La Florida','La Florida','Tienda asociada',array['Lunes a jueves: 08:30 a 17:30','Viernes: 08:30 a 16:00','Sábado: 08:30 a 14:00']::text[],true),
  ('1','Cesfam Los Castaños','Diagonal Los Castaños 5820, La Florida','La Florida','Centro de salud',array['Lunes a jueves: 08:00 a 20:00','Viernes: 08:00 a 19:00','Sábado: 09:00 a 13:00']::text[],true),
  ('2','DUOC UC Plaza Vespucio','Froilán Roa 731, La Florida','La Florida','Punto limpio',array['Lunes a viernes: 09:00 a 21:00','Sábado: 09:00 a 14:00']::text[],false),
  ('5','DUOC UC Puente Alto','Av. Concha y Toro 1340, Puente Alto','Puente Alto','Punto limpio',array['Lunes a viernes: 09:00 a 21:00','Sábado: 09:00 a 14:00']::text[],false),
  ('7','Edificio Consistorial La Cisterna','Av. Pedro Aguirre Cerda 0101, La Cisterna','La Cisterna','Tienda asociada',array['Lunes a viernes: 09:00 a 14:00']::text[],true),
  ('8','Centro Cívico Cultural El Bosque','Eleuterio Ramírez 10264, El Bosque','El Bosque','Punto municipal','{}'::text[],true),
  ('10','Estadio Lo Blanco','Av. Lo Blanco 550, El Bosque','El Bosque','Punto municipal','{}'::text[],true),
  ('9','DIMAO San Bernardo','América 281, San Bernardo','San Bernardo','Punto municipal',array['Lunes a viernes: 09:00 a 17:00']::text[],true),
  ('11','Edificio Consistorial San Bernardo','Dirección por confirmar, San Bernardo','San Bernardo','Punto municipal','{}'::text[],true),
  ('12','DUOC UC San Bernardo','Freire 857, San Bernardo','San Bernardo','Punto limpio',array['Lunes a viernes: 08:30 a 20:30','Sábado: 09:00 a 14:00']::text[],false);

insert into public.punto_categorias values ('4','celulares'), ('4','baterias'), ('4','cables'), ('3','celulares'), ('3','laptops'), ('1','baterias'), ('1','cables'), ('2','celulares'), ('2','baterias'), ('2','laptops'), ('2','cables'), ('5','celulares'), ('5','baterias'), ('5','laptops'), ('5','cables'), ('7','celulares'), ('7','baterias'), ('7','cables'), ('8','baterias'), ('8','laptops'), ('8','cables'), ('10','baterias'), ('10','laptops'), ('10','cables'), ('9','celulares'), ('9','baterias'), ('9','laptops'), ('9','cables'), ('11','celulares'), ('11','baterias'), ('11','laptops'), ('11','cables'), ('12','celulares'), ('12','baterias'), ('12','laptops'), ('12','cables');

insert into public.sectores (id,nombre,comuna,capacidad_kg,carga_base_kg) values
 ('lf-vicuna','Sector Vicuña Mackenna, La Florida','La Florida',1500,1080),
 ('pa-centro','Sector Centro, Puente Alto','Puente Alto',1500,0),
 ('lc-centro','Sector Centro, La Cisterna','La Cisterna',1500,0),
 ('eb-centro','Sector Centro, El Bosque','El Bosque',1500,0),
 ('sb-centro','Sector Centro, San Bernardo','San Bernardo',1500,0);

insert into public.recompensas (id,titulo,comercio,costo,icono) values
 ('r1','20% en un cable USB-C','Tienda asociada (ejemplo)',500,'cable'),
 ('r2','15% en un cargador nuevo','Tienda asociada (ejemplo)',800,'power'),
 ('r3','$5.000 en reparación de celular','Servicio técnico asociado (ejemplo)',1500,'build'),
 ('r4','10% en reparación de notebook','Servicio técnico asociado (ejemplo)',2500,'laptop_mac');
