import fillInBlank from "./examples/fill_in_blank.pgml";
import matching from "./examples/matching.pgml";
import multipleAnswerMatching from "./examples/multiple_answer_matching.pgml";
import multipleAnswer from "./examples/multiple_answer.pgml";
import multipleChoice from "./examples/multiple_choice.pgml";
import multipleChoiceNumeric from "./examples/multiple_choice_numeric.pgml";
import numeric from "./examples/numeric.pgml";
import ordering from "./examples/ordering.pgml";

interface ExampleProblem {
  readonly filename: string;
  readonly label: string;
  readonly source: string;
}

export const exampleProblems = [
  { filename: "multiple_choice.pgml", label: "MC: multiple choice", source: multipleChoice },
  { filename: "multiple_answer.pgml", label: "MA: multiple answer", source: multipleAnswer },
  { filename: "matching.pgml", label: "MATCH: matching", source: matching },
  { filename: "ordering.pgml", label: "ORDER: ordering", source: ordering },
  { filename: "fill_in_blank.pgml", label: "FIB: fill in the blank", source: fillInBlank },
  { filename: "numeric.pgml", label: "NUMERIC: numerical answer", source: numeric },
  {
    filename: "multiple_choice_numeric.pgml",
    label: "MC + NUMERIC: multipart",
    source: multipleChoiceNumeric,
  },
  {
    filename: "multiple_answer_matching.pgml",
    label: "MA + MATCH: multipart",
    source: multipleAnswerMatching,
  },
] as const satisfies readonly ExampleProblem[];
