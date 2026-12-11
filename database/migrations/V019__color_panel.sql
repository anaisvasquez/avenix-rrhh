-- Color del panel de escritorio, elegido por cada persona (independiente del color de su app en el celular).
ALTER TABLE configuracion_usuario ADD COLUMN color_panel text CHECK (color_panel IS NULL OR color_panel ~ '^#[0-9A-F]{6}$');
