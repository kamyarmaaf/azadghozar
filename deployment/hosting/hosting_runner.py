"""Cron entry point; secrets are read from the existing Passenger environment."""
from pathlib import Path
import os
import sys
from hosting_env import load_hosting_environment

root = Path(__file__).resolve().parent
os.chdir(root)
sys.path.insert(0, str(root))
load_hosting_environment(root)
from django.core.management import execute_from_command_line
execute_from_command_line([str(root / 'manage.py'), 'hosting_jobs', *sys.argv[1:]])
