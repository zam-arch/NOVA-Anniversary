


function setupMenu95(){
 const menu=$('mainMenu17');
 menu.classList.add('anniversary95');
 const wall=$('wallpaper95'); if(wall) wall.style.backgroundImage='none';
 const shade=$('wallpaperShade95'); if(shade) shade.style.opacity='.98';
 const brand=menu.querySelector('.brand17 div'); if(brand) brand.innerHTML='<b>N.O.V.A. <em>ANNIVERSARY</em></b><small>COLECCIÓN · CENTRO DE OPERACIONES</small>';
 const version=menu.querySelector('.version17'); if(version) version.innerHTML='DESARROLLO PRIVADO <strong>V0.112</strong>';
 const status=$('menuStatus94'); if(status) status.textContent='N.O.V.A. ANNIVERSARY · N.O.V.A. 1 EN RECUPERACIÓN';
 const hint=$('menuHint94'); if(hint && !hint.textContent) hint.textContent='Elige una ruta. El fondo animado permanece tenue para no interferir con el menú.';
}