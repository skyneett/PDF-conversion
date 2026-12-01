import { describe, expect, it } from 'vitest';
import { parseHeaderImageAnchors } from './docxHeaderImages';

const HEADER_XML = `
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:p>
    <w:r>
      <w:drawing>
        <wp:anchor>
          <wp:positionH relativeFrom="page">
            <wp:posOffset>333375</wp:posOffset>
          </wp:positionH>
          <wp:positionV relativeFrom="paragraph">
            <wp:posOffset>-72350</wp:posOffset>
          </wp:positionV>
          <wp:extent cx="748030" cy="638175"/>
          <a:graphic>
            <a:graphicData>
              <a:blip r:embed="rId1"/>
            </a:graphicData>
          </a:graphic>
        </wp:anchor>
      </w:drawing>
    </w:r>
  </w:p>
</w:hdr>`;

describe('parseHeaderImageAnchors', () => {
  it('extrae posición y tamaño del ancla en puntos', () => {
    const relationships = new Map([['rId1', 'media/image2.png']]);
    const media = new Map([['word/media/image2.png', 'YWJj']]);

    const [anchor] = parseHeaderImageAnchors(HEADER_XML, relationships, media);

    expect(anchor).toBeDefined();
    expect(anchor.dataUrl).toBe('data:image/png;base64,YWJj');
    expect(anchor.x).toBeCloseTo(26.25, 2);
    expect(anchor.y).toBeCloseTo(-5.7, 1);
    expect(anchor.width).toBeCloseTo(58.9, 1);
    expect(anchor.height).toBeCloseTo(50.25, 2);
    expect(anchor.relativeX).toBe('page');
    expect(anchor.relativeY).toBe('paragraph');
  });

  it('ignora anclas sin relación de imagen', () => {
    const media = new Map([['word/media/image2.png', 'YWJj']]);

    expect(parseHeaderImageAnchors(HEADER_XML, new Map(), media)).toEqual([]);
  });
});
