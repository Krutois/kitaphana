import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / 'scripts'))
from gutenberg_authors import author


class GutenbergAuthorTests(unittest.TestCase):
    def test_living_author_name_does_not_include_birth_year(self):
        self.assertEqual(author('Brown, Paul Cameron, 1948-'),
                         {'name': 'Brown, Paul Cameron', 'birthYear': 1948})

    def test_ancient_and_uncertain_source_dates(self):
        self.assertEqual(author('Lucan, 39-65'), {'name': 'Lucan', 'birthYear': 39, 'deathYear': 65})
        self.assertEqual(author('Homer, -750?--650?'), {'name': 'Homer', 'birthYear': -750, 'deathYear': -650})

    def test_unknown_birth_date_does_not_invent_a_year(self):
        self.assertEqual(author('Historical Author, -1890'), {'name': 'Historical Author', 'deathYear': 1890})

    def test_regular_author_dates_are_retained(self):
        self.assertEqual(author('Austen, Jane, 1775-1817'),
                         {'name': 'Austen, Jane', 'birthYear': 1775, 'deathYear': 1817})

    def test_names_and_contributor_roles(self):
        self.assertEqual(author('Anonymous'), {'name': 'Anonymous'})
        self.assertEqual(author('Henry VIII'), {'name': 'Henry VIII'})
        self.assertIsNone(author('Smith, Jane [Translator]'))
        self.assertIsNone(author(''))


if __name__ == '__main__': unittest.main()
