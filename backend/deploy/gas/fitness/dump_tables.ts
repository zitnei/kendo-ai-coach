// 新体力テストの採点表・全国平均を JSON にして書き出す（GAS版サイトを作るため）。
//
// 数字はアプリ本体（frontend/src/lib/*.ts）だけに置き、ここでは写さない。
// 表を直すときは本体を直して、make_gas_fitness.py を実行しなおす。
import {
  ITEM_DEFS, SCORE_TABLES, GRADE_TABLES, FITNESS_AGE_TABLE, BAND_LABEL, SOURCE_URL,
} from '../../../../frontend/src/lib/fitnessTest';
import {
  NATIONAL, GRADE_LABEL, GRADE_AGES, SURVEY_YEAR, SURVEY_NAME, SURVEY_URL,
} from '../../../../frontend/src/lib/fitnessAverage';

console.log(JSON.stringify({
  ITEM_DEFS, SCORE_TABLES, GRADE_TABLES, FITNESS_AGE_TABLE, BAND_LABEL, SOURCE_URL,
  NATIONAL, GRADE_LABEL, GRADE_AGES, SURVEY_YEAR, SURVEY_NAME, SURVEY_URL,
}));
