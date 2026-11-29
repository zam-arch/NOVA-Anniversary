# Fuente original local

Referencia: N.O.V.A. iPad 1.0.6, IPA aportado por el usuario.

- Tamaño: 170155866 bytes.
- SHA-256: `8fa64d2169ba9e4f264c708872ddf30151ed14455be48f7937907a582a956772`.
- Guardar una copia autorizada en `local/originals/nova-ipad-1.0.6.ipa` (ruta ignorada por Git). No subirla al repositorio público ni a sus Releases.
- Colocar los resultados extraídos en `local/extracted/`.
- Verificar la suma con `sha256sum local/originals/nova-ipad-1.0.6.ipa` o `Get-FileHash` en PowerShell.
- Instalar NumPy en el entorno Python y ejecutar `python reverse-engineering/recover50.py local/originals/nova-ipad-1.0.6.ipa --out local/extracted/`.

Claude Code y Codex pueden trabajar sobre este repositorio con una copia local de los datos. El conector GitHub por sí solo no concede acceso a la carpeta local. Usar un entorno con acceso autorizado a ella. El código completo v0.112 sigue pendiente de migración; consultar docs/STATUS.md y el paquete de transferencia local.
