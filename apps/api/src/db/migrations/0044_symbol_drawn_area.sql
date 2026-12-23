-- 0044 ADR-082: a route end counts at a symbol within 1 m of what the symbol draws.
--
-- The import keeps the rectangle a block draws (drawing units, attributes left out); the build
-- places it with the item. Files read before this migration have no area and keep the point rule
-- until they are processed again.

ALTER TABLE cad_inserts ADD COLUMN drawn_area geometry(Polygon, 0);

ALTER TABLE design_features ADD COLUMN drawn_area geometry;
ALTER TABLE design_features ADD CONSTRAINT design_features_drawn_area_check CHECK (
  drawn_area IS NULL
  OR (feature_type <> 'route'
      AND GeometryType(drawn_area) = 'POLYGON'
      AND ST_SRID(drawn_area) = ST_SRID(geom)));

-- `nearestEndElement` searches the area, or the point when there is none.
CREATE INDEX design_features_end_area_gix
  ON design_features USING gist ((COALESCE(drawn_area, geom)));
