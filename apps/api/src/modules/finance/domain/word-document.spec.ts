import { describe, expect, it } from 'vitest';
import {
  documentFileName,
  documentValues,
  fillPartXml,
  findLabelsInPartXml,
  findPlaces,
  missingLabels,
} from './word-document.js';
import {
  paragraph,
  paragraphTexts,
  SECTOR_LETTER_PARAGRAPHS,
  WARRANTY_PARAGRAPHS,
  WARRANTY_WITHOUT_GOVERNORATE,
} from '../testing/document-template-fixture.js';
import { formatDocumentTotal } from '@ftth/shared';

const values = documentValues({
  certificateNumber: 72,
  workOrderNumber: 'WO-7',
  central: 'سنترال-س',
  governorate: 'محافظة-ص',
  siteNames: ['موقع أ', 'موقع ب'],
  totalBeforeVat: '91798.5765',
  formatTotal: formatDocumentTotal,
});

const fill = (...paragraphs: string[]) => {
  const result = fillPartXml(paragraphs.join(''), values);
  return { texts: paragraphTexts(result.xml), found: result.found, xml: result.xml };
};

describe('findPlaces', () => {
  const textOf = (text: string) =>
    findPlaces(text).map((p) => `${p.label}:${text.slice(p.start, p.end)}`);

  it('finds the brackets after «المستخلص رقم», «بمستخلص الأعمال رقم» and the dots after a label', () => {
    expect(textOf('المستخلص رقم (71)')).toEqual(['certificateNumber:71']);
    expect(textOf('بمستخلص الأعمال رقم ( 71 )')).toEqual(['certificateNumber: 71 ']);
    expect(textOf('بأجمالي قيمة ......')).toEqual(['total:......']);
    expect(textOf('اجمالي قيمة …… جنيه')).toEqual(['total:……']);
  });

  it('allows «:» and spaces between the label and the brackets', () => {
    expect(textOf('بسنترال: (العوجة)')).toEqual(['central:العوجة']);
    expect(textOf('بسنترال :   ...')).toEqual(['central:...']);
  });

  it('matches Persian letter forms and hamza forms', () => {
    expect(textOf('بأجمالي قیمة (0)')).toEqual(['total:0']);
    expect(textOf('أمر تكليف رقم (15)')).toEqual(['workOrder:15']);
    expect(textOf('امر تكليف رقم (15)')).toEqual(['workOrder:15']);
  });

  it('ignores a label with no brackets or dots, a single dot and brackets too far away', () => {
    expect(textOf('محافظة شمال سيناء')).toEqual([]);
    expect(textOf('مواقع.')).toEqual([]);
    expect(textOf('سنترال ثم كلام كثير جدا جدا جدا جدا (x)')).toEqual([]);
    expect(textOf('سنترال (غير مغلق')).toEqual([]);
  });

  it('does not let one bracket serve two labels', () => {
    expect(textOf('سنترال محافظة (س)')).toEqual(['governorate:س']);
  });

  it('fills every place of a label', () => {
    expect(textOf('مستخلص رقم (1) ثم مستخلص رقم (2)')).toEqual([
      'certificateNumber:1',
      'certificateNumber:2',
    ]);
  });
});

describe('fillPartXml', () => {
  it('fills the warranty sample: a label split across runs, old values replaced', () => {
    const { texts, found } = fill(...WARRANTY_PARAGRAPHS);
    expect(texts).toEqual([
      'شهادة ضمان',
      'نشهد بأن الاعمال الخاصة بأمر تكليف رقم (WO-7) محافظة (محافظة-ص)',
      'وذلك بالمستخلص رقم (72) بموقع ام شيحان – العوجة',
      'التاريخ في: ',
    ]);
    expect(found).toEqual(['certificateNumber', 'workOrder', 'governorate']);
  });

  it('fills the sector letter sample: Persian ی, dots, ellipsis, central and sites', () => {
    const { texts, found } = fill(...SECTOR_LETTER_PARAGRAPHS);
    expect(texts).toEqual([
      'السيد المهندس / رئيس القطاع',
      'بالإشارة الى مستخلص الأعمال رقم (72) عن أعمال سنترال: (سنترال-س) لمواقع (موقع أ – موقع ب)',
      'بأجمالي قیمة 91,798.577 جنيه مصري',
      'بأجمالي قیمة 91,798.577 جنيه',
    ]);
    expect(found).toEqual(['certificateNumber', 'central', 'sites', 'total']);
  });

  it('keeps everything outside the changed text nodes byte-identical', () => {
    const untouched = paragraph('محضر', ' بدون مكان');
    const filled = fillPartXml(`${untouched}${WARRANTY_PARAGRAPHS[2]}`, values).xml;
    expect(filled.startsWith(untouched)).toBe(true);
    // the changed paragraph keeps its properties and run structure
    expect(filled).toContain('<w:pPr><w:bidi/></w:pPr>');
    expect(filled.match(/<w:r>/g)).toHaveLength(4);
  });

  it('puts the value in the run where the replaced text starts and empties the following runs', () => {
    const xml = paragraph('أمر تكليف رقم (', '1', '5', ')');
    const result = fillPartXml(xml, { workOrder: 'WO-7' }).xml;
    expect(paragraphTexts(result)).toEqual(['أمر تكليف رقم (WO-7)']);
    expect(result).toContain('>WO-7</w:t>');
    expect(result.match(/<w:t [^>]*><\/w:t>/g)).toHaveLength(1);
  });

  it('writes into an empty bracket pair that is split over two runs', () => {
    const xml = paragraph('مستخلص رقم (', ')');
    expect(paragraphTexts(fillPartXml(xml, { certificateNumber: '9' }).xml)).toEqual([
      'مستخلص رقم (9)',
    ]);
  });

  it('escapes XML in values and reads entities in the template text', () => {
    const xml =
      '<w:p><w:r><w:t>مواقع &amp; (</w:t></w:r><w:r><w:t>x</w:t></w:r><w:r><w:t>)</w:t></w:r></w:p>';
    const result = fillPartXml(xml, { sites: 'أ & <ب>' }).xml;
    expect(result).toContain('أ &amp; &lt;ب&gt;');
    expect(paragraphTexts(result)).toEqual(['مواقع & (أ & <ب>)']);
  });

  it('adds xml:space preserve when the written text has edge spaces', () => {
    const xml =
      '<w:p><w:r><w:t>مستخلص رقم (</w:t></w:r><w:r><w:t>x</w:t></w:r><w:r><w:t>) </w:t></w:r></w:p>';
    expect(fillPartXml(xml, { certificateNumber: ' 5 ' }).xml).toContain(
      '<w:t xml:space="preserve"> 5 </w:t>',
    );
  });

  it('does not touch a label without a value, only reports it', () => {
    const xml = paragraph('أمر تكليف رقم (15)');
    const result = fillPartXml(xml, {});
    expect(result.xml).toBe(xml);
    expect(result.found).toEqual(['workOrder']);
  });

  it('leaves a place empty when the version has no value for it (central null)', () => {
    const none = documentValues({
      certificateNumber: 1,
      workOrderNumber: '1',
      central: null,
      governorate: null,
      siteNames: [],
      totalBeforeVat: '0',
      formatTotal: formatDocumentTotal,
    });
    const xml = paragraph('بسنترال (القديم) محافظة ...');
    expect(paragraphTexts(fillPartXml(xml, none).xml)).toEqual(['بسنترال () محافظة ']);
  });

  it('survives text nodes that are self-closing or missing', () => {
    const xml = '<w:p><w:r><w:t/></w:r><w:r><w:tab/><w:t>مستخلص رقم (1)</w:t></w:r></w:p><w:p/>';
    expect(fillPartXml(xml, { certificateNumber: '2' }).xml).toBe(
      '<w:p><w:r><w:t/></w:r><w:r><w:tab/><w:t>مستخلص رقم (2)</w:t></w:r></w:p><w:p/>',
    );
  });
});

describe('inspection', () => {
  it('lists the labels with a place', () => {
    expect(findLabelsInPartXml(WARRANTY_PARAGRAPHS.join(''))).toEqual([
      'certificateNumber',
      'workOrder',
      'governorate',
    ]);
  });

  it('reports the required labels of the type that have no place', () => {
    const found = findLabelsInPartXml(WARRANTY_WITHOUT_GOVERNORATE.document.join(''));
    expect(found).toEqual(['certificateNumber', 'workOrder']);
    expect(missingLabels('warranty', found)).toEqual(['governorate']);
    expect(missingLabels('sectorLetter', found)).toEqual(['central', 'sites', 'total']);
    expect(missingLabels('handover', [])).toEqual([
      'certificateNumber',
      'sites',
      'central',
      'governorate',
    ]);
  });
});

describe('document values and names', () => {
  it('joins the sites with « – » and formats the total', () => {
    expect(values.sites).toBe('موقع أ – موقع ب');
    expect(values.total).toBe('91,798.577');
    expect(values.certificateNumber).toBe('72');
  });

  it('names files after the type and the certificate number', () => {
    expect(documentFileName('warranty', 71, 'docx')).toBe('شهادة-الضمان-مستخلص-71.docx');
    expect(documentFileName('handover', 71, 'pdf')).toBe('شهادة-التسليم-الابتدائي-مستخلص-71.pdf');
  });
});

describe('adjacent labels', () => {
  it('finds the bracket of each label when labels follow each other', () => {
    const text = 'لمواقع (  ) بسنترال  ( ) محافظة ......';
    expect(findPlaces(text).map((p) => `${p.label}:${text.slice(p.start, p.end)}`)).toEqual([
      'sites:  ',
      'central: ',
      'governorate:......',
    ]);
  });
});

describe('the sites word «موقع» / «مواقع» (owner 2026-12-08)', () => {
  const textOf = (text: string) =>
    findPlaces(text).map((p) => `${p.label}:${text.slice(p.start, p.end)}`);
  const withSites = (...siteNames: string[]) =>
    documentValues({
      certificateNumber: 1,
      workOrderNumber: '1',
      central: null,
      governorate: null,
      siteNames,
      totalBeforeVat: '0',
      formatTotal: formatDocumentTotal,
    });
  const filled = (xml: string, ...siteNames: string[]) =>
    paragraphTexts(fillPartXml(xml, withSites(...siteNames)).xml);

  it('takes the singular word as the sites label, alone or after «ب» / «ل» / «في»', () => {
    expect(textOf('موقع (x)')).toEqual(['sites:x']);
    expect(textOf('بموقع (x)')).toEqual(['sites:x']);
    expect(textOf('لموقع ......')).toEqual(['sites:......']);
    expect(textOf('في موقع: (x)')).toEqual(['sites:x']);
    expect(textOf('في مواقع (x)')).toEqual(['sites:x']);
  });

  it('does not take other words built on «موقع» («الموقع أدناه», «الموقعين», «موقعه»)', () => {
    expect(textOf('الموقع أدناه ......')).toEqual([]);
    expect(textOf('نحن الموقعين (x)')).toEqual([]);
    expect(textOf('موقعه (x)')).toEqual([]);
  });

  it('writes «موقع» for one site and keeps what is joined before the word', () => {
    expect(filled(paragraph('لمواقع (   )'), 'س')).toEqual(['لموقع (س)']);
    expect(filled(paragraph('في مواقع ......'), 'س')).toEqual(['في موقع س']);
    expect(filled(paragraph('بموقع (x)'), 'س')).toEqual(['بموقع (س)']);
  });

  it('writes «مواقع» for two sites or more', () => {
    expect(filled(paragraph('بموقع (x)'), 'أ', 'ب')).toEqual(['بمواقع (أ – ب)']);
    expect(filled(paragraph('في موقع ......'), 'أ', 'ب', 'ج')).toEqual(['في مواقع أ – ب – ج']);
    expect(filled(paragraph('مواقع (x)'), 'أ', 'ب')).toEqual(['مواقع (أ – ب)']);
  });

  it('switches the word when it is split over runs, next to other labels', () => {
    expect(filled(paragraph('عن أعمال لموا', 'قع (', ') بسنترال (ق)'), 'س')).toEqual([
      'عن أعمال لموقع (س) بسنترال ()',
    ]);
  });

  it('leaves the word as typed when there is no site', () => {
    expect(filled(paragraph('لموقع (x)'))).toEqual(['لموقع ()']);
  });

  it('leaves the word bytes untouched when it already fits the number of sites', () => {
    const xml = paragraph('لموقع ', '(x)');
    const result = fillPartXml(xml, withSites('س')).xml;
    expect(result).toContain('>لموقع </w:t>');
  });

  it('counts the sites in the document values', () => {
    expect(withSites('أ', 'ب').siteCount).toBe(2);
    expect(values.siteCount).toBe(2);
  });
});
